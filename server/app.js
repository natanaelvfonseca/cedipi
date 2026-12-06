import {createGetLaraContactMemoryHandler} from "./lara-contact-memory.js";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import { createGetAgendaPolicyHandler, createPutAgendaPolicyHandler } from "./agenda-policy-handlers.js";
import { createDatabaseHealthHandler } from "./database-health.js";
import { createLaraOperationsHandler } from "./lara-operations-handlers.js";
import { createLaraWebhookHandler } from "./lara-webhook.js";
import {
 createGetMediaAnalysisHandler,
} from "./lara-media-handlers.js";
import {
  createListOfficialCatalogHandler,
  createListBookingRequestsHandler,
  createLaraReadinessHandler,
  createReadOfficialDocumentHandler,
  createNativeBookingActionHandler,
} from "./cedipi-clinic-handlers.js";
import {
  createListLaraKnowledgeHandler,
  createAddLaraKnowledgeHandler,
  createListLaraHandoffsHandler,
  createPatchLaraKnowledgeHandler,
  createCloseLaraHandoffHandler,
} from "./lara-admin-handlers.js";
import {
  createConnectWhatsAppHandler,
  createDisconnectWhatsAppHandler,
  createGetWhatsAppInstanceHandler,
} from "./whatsapp-handlers.js";
import {
  createListAppointmentsHandler,
  createListAvailabilityHandler,
  createListDoctorsHandler,
} from "./scheduling-handlers.js";
import { createLiveAvailabilityHandler } from "./n8n-agenda-handlers.js";
import { createNativeLiveAvailabilityHandler } from "./native-availability-handler.js";
import { createPostAppointmentHandler } from "./appointments-handlers.js";
import {
  createDeleteScheduleBlocksHandler,
  createListScheduleBlocksHandler,
  createPostScheduleBlocksHandler,
} from "./schedule-blocks-handlers.js";
import {
  createGetAiControlHandler,
  createPatchAiControlHandler,
} from "./ai-control-handlers.js";
import {
  createGetConversationAiControlHandler,
  createGetWhatsAppMessageMediaHandler,
  createListWhatsAppConversationsHandler,
  createListWhatsAppMessagesHandler,
  createPatchConversationAiControlHandler,
  createSendWhatsAppMessageHandler,
} from "./whatsapp-conversations-handlers.js";
import { createAuthService } from "./auth-service.js";
import { createLoginRateLimiter } from "./login-rate-limit.js";
import {
  createChangePasswordHandler,
  createLoginHandler,
  createLogoutHandler,
  createMeHandler,
  createUsersHandlers,
} from "./auth-handlers.js";
import { createRequireAuth, requireAdmin, requirePasswordChanged, verifySameOrigin } from "./auth-middleware.js";
import { createRequireInternalSecret } from "./internal-auth.js";
import { getGlobalAiEnabled, setGlobalAiEnabled } from "./ai-control-repository.js";
import { listAvailability } from "./scheduling-repository.js";

const serverDirectory = path.dirname(fileURLToPath(import.meta.url));
const distDirectory = path.resolve(serverDirectory, "../dist");

export function createApp({
  authService = createAuthService(),
  loginRateLimiter = createLoginRateLimiter(),
  aiControlReader = getGlobalAiEnabled,
  aiControlWriter = setGlobalAiEnabled,
  availabilityReader = listAvailability,
  internalApiSecret = process.env.N8N_INTERNAL_API_SECRET,
} = {}) {
  const app = express();

  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  app.post("/api/webhooks/evolution/lara", express.json({ limit: "128kb" }), createLaraWebhookHandler());
  app.use(express.json({ limit: "32kb" }));
  app.use("/api", verifySameOrigin);
  app.get("/api/health/database", createDatabaseHealthHandler());
  app.post("/api/auth/login", createLoginHandler(authService, loginRateLimiter));
  app.get(
    "/api/internal/ai-control",
    createRequireInternalSecret(internalApiSecret),
    createGetAiControlHandler(aiControlReader),
  );
  app.get(
    "/api/internal/scheduling/availability",
    createRequireInternalSecret(internalApiSecret),
    createListAvailabilityHandler(availabilityReader),
  );

  app.use("/api", createRequireAuth(authService));
  app.get("/api/auth/me", createMeHandler());
  app.post("/api/auth/logout", createLogoutHandler(authService));
  app.post("/api/auth/change-password", createChangePasswordHandler(authService));
  app.use("/api", requirePasswordChanged);

  const users = createUsersHandlers(authService);
  app.get("/api/users", requireAdmin, users.list);
  app.post("/api/users", requireAdmin, users.create);
  app.patch("/api/users/:userId", requireAdmin, users.update);
  app.post("/api/users/:userId/reset-password", requireAdmin, users.resetPassword);
  app.get("/api/agenda/policies", requireAdmin, createGetAgendaPolicyHandler());
  app.put("/api/agenda/policies", requireAdmin, createPutAgendaPolicyHandler());
  app.get("/api/lara/readiness", requireAdmin, createLaraReadinessHandler());
  app.get("/api/lara/operations", requireAdmin, createLaraOperationsHandler());
  app.get("/api/lara/catalog", requireAdmin, createListOfficialCatalogHandler());
  app.get("/api/lara/booking-requests", requireAdmin, createListBookingRequestsHandler());
  app.post("/api/lara/booking-requests/:id/action", requireAdmin,
    createNativeBookingActionHandler());
  app.get("/api/lara/official-documents/:number", requireAdmin,
    createReadOfficialDocumentHandler());
  app.get("/api/lara/knowledge", requireAdmin, createListLaraKnowledgeHandler());
  app.post("/api/lara/knowledge", requireAdmin, createAddLaraKnowledgeHandler());
  app.get("/api/lara/handoffs", requireAdmin, createListLaraHandoffsHandler());
  app.patch("/api/lara/knowledge/:sourceId", requireAdmin, createPatchLaraKnowledgeHandler());
  app.post("/api/lara/handoffs/:id/close", requireAdmin, createCloseLaraHandoffHandler());
  app.get("/api/whatsapp/instance", createGetWhatsAppInstanceHandler());
  app.post("/api/whatsapp/instance/connect", createConnectWhatsAppHandler());
  app.post("/api/whatsapp/instance/disconnect", createDisconnectWhatsAppHandler());
  app.get("/api/whatsapp/conversations", createListWhatsAppConversationsHandler());
  app.get("/api/whatsapp/conversations/:conversationId/memory", createGetLaraContactMemoryHandler());
  app.get("/api/whatsapp/conversations/:conversationId/messages", createListWhatsAppMessagesHandler());
  app.get("/api/whatsapp/conversations/:conversationId/messages/:messageId/media", createGetWhatsAppMessageMediaHandler());
  app.get("/api/whatsapp/conversations/:conversationId/messages/:messageId/analysis",
    createGetMediaAnalysisHandler());
  app.post("/api/whatsapp/conversations/:conversationId/messages", createSendWhatsAppMessageHandler());
  app.get("/api/whatsapp/conversations/:phone/ai-control", createGetConversationAiControlHandler());
  app.patch("/api/whatsapp/conversations/:phone/ai-control", createPatchConversationAiControlHandler());
  app.get("/api/doctors", createListDoctorsHandler());
  app.get("/api/scheduling/availability", createListAvailabilityHandler(availabilityReader));
  app.get("/api/scheduling/live-availability",
    (process.env.CEDIPI_APPOINTMENTS_BACKEND??"native")==="native"
      ?createNativeLiveAvailabilityHandler():process.env.CEDIPI_APPOINTMENTS_BACKEND==="n8n"
        ?createLiveAvailabilityHandler():(_req,res)=>res.status(503).json({ok:false,error:"availability_backend_unavailable"}));
  app.get("/api/scheduling/blocks", createListScheduleBlocksHandler());
  app.post("/api/scheduling/blocks", createPostScheduleBlocksHandler());
  app.delete("/api/scheduling/blocks", createDeleteScheduleBlocksHandler());
  app.get("/api/appointments", createListAppointmentsHandler());
  app.post("/api/appointments", createPostAppointmentHandler());
  app.get("/api/ai-control", createGetAiControlHandler(aiControlReader));
  app.patch("/api/ai-control", createPatchAiControlHandler(aiControlWriter));
  app.use(express.static(distDirectory));
  app.use((request, response, next) => {
    if (request.method !== "GET" || request.path.startsWith("/api/")) {
      next();
      return;
    }

    response.sendFile(path.join(distDirectory, "index.html"));
  });
  app.use((error, _request, response, _next) => {
    console.error("Erro interno na API CEDIPI.");
    if (!response.headersSent) response.status(500).json({ ok: false, error: "internal_error" });
  });

  return app;
}
