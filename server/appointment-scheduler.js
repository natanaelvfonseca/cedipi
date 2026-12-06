import { createAppointment as scheduleViaN8n } from "./n8n-agenda-client.js";
import { scheduleGoogleAppointment, GoogleCalendarError } from "./google-calendar-scheduler.js";

// Native is the default; legacy adapters are explicit rollback options only.
export function createAppointmentScheduler(mode = process.env.CEDIPI_APPOINTMENTS_BACKEND ?? "native") {
  if (mode === "native") return async ({start,end})=>({
    status:"agendado",start,end,googleEventId:null,googleCalendarId:null,
  });
  if (mode === "n8n") return scheduleViaN8n;
  if (mode === "google") return scheduleGoogleAppointment;
  throw new GoogleCalendarError("appointment_backend_invalid", 503);
}

export function scheduleAppointment(input) {
  return createAppointmentScheduler()(input);
}
