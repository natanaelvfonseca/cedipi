import { createLaraTestPoller } from "./lara-test-poller.js";
import { createLaraWorker } from "./lara-worker-service.js";
import { canLaraReply, getConversationAiEnabled } from "./ai-conversation-control-repository.js";

/**
 * A strict single-contact test may operate while the GLOBAL Lara control is
 * paused, keeping the old n8n receptionist disabled for all other contacts.
 * Requires an explicit opt-in. The per-contact switch remains authoritative.
 */
export function createLaraTestReplyGate({
  allowWhileGlobalPaused = process.env.LARA_TEST_ALLOW_PAUSED_GLOBAL === "true",
  testMode = process.env.LARA_TEST_MODE === "true",
  allowedPhone = process.env.LARA_TEST_PHONE,
  regularGate = canLaraReply,
  contactEnabled = getConversationAiEnabled,
} = {}) {
  if (!allowWhileGlobalPaused) return regularGate;
  if (!testMode || !/^55\d{10,11}$/.test(allowedPhone ?? "")) {
    throw new Error("Lara test override requires a valid allowlisted test contact");
  }
  return async phone => phone === allowedPhone && await contactEnabled(phone) === true;
}

/**
 * Separate, explicit test mode. A strict allowlist and a fixed LID JID
 * protect existing patients while the original n8n webhook remains in place.
 */
export function startLaraTestMode({
  poller = createLaraTestPoller(),
  worker = createLaraWorker({
    enabled: true,
    cutoverConfirmed: true,
    controlBackend: "database",
    allowedPhone: process.env.LARA_TEST_PHONE,
    canReply: createLaraTestReplyGate(),
  }),
  log = console,
  pollEveryMs = 6000,
} = {}) {
  if (process.env.LARA_TEST_MODE !== "true") return () => {};
  if (process.env.LARA_INGEST_ENABLED === "true" ||
      process.env.LARA_OUTBOUND_ENABLED === "true" ||
      process.env.LARA_CUTOVER_CONFIRMED === "true") {
    throw new Error("Lara test mode must not run alongside global native cutover");
  }

  let stopped = false;
  let running = false;
  async function tick() {
    if (running || stopped) return;
    running = true;
    try {
      try {
        await poller.pollOnce();
      } catch {
        log.warn("Lara test mode: failed to read Evolution inbox");
      }
      try {
        const outcome = await worker.runOnce();
        if (["manual_review","configuration_error","retry_pending"].includes(outcome.status)) {
          log.warn("Lara test mode: " + outcome.status);
        }
      } catch {
        log.warn("Lara test mode: worker unavailable");
      }
    } finally {
      running = false;
    }
  }
  const timer = setInterval(() => { void tick(); }, pollEveryMs);
  timer.unref();
  void tick();
  log.info("Lara test mode active for one allowlisted contact.");
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}
