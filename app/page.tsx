"use client";

import {
  AlertTriangle, Ban, CalendarDays, Check, ChevronLeft, ChevronRight, Clock3,
  FileText, Menu, MessageCircle, MessagesSquare, Plus, RefreshCw, Settings, Sparkles, Stethoscope,
  UserRound, UsersRound, X,
} from "lucide-react";
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AgendaApiError,
  getAppointments,
  getAvailability,
  getDoctors,
  deleteScheduleBlocks,
  postAppointmentAndRefresh,
  postScheduleBlocks,
  type ApiAppointment,
  type AvailabilitySlot,
  type Doctor,
} from "./agenda-api";
import {
  acquireSubmissionLock,
  appointmentErrorMessage,
  appointmentView,
  availableSlotsForAppointments,
  buildCreateAppointmentPayload,
  doctorById,
  doctorInitials,
  slotLocalParts,
} from "./agenda-model";
import { Conversations } from "./conversations";
import { WhatsAppSidebarStatus } from "./whatsapp-sidebar-status";
import { AccountMenu } from "./account-menu";
import { useAuth } from "./auth-context";
import { UsersScreen } from "./users";
import { LaraManagement } from "./lara-management";
import { AgendaPolicies } from "./agenda-policies";

type ViewMode = "day" | "week";
type AppView = "agenda" | "conversations" | "patients" | "doctors" | "users" | "lara" | "agenda-policies" | "settings";
type ComingSoonView = Exclude<AppView, "agenda" | "conversations" | "users" | "lara" | "agenda-policies">;

const navItems = [
  { id: "agenda" as const, label: "Agenda", icon: CalendarDays },
  { id: "conversations" as const, label: "Conversas", icon: MessagesSquare },
  { id: "patients" as const, label: "Pacientes", icon: UsersRound },
  { id: "doctors" as const, label: "Médicos", icon: Stethoscope },
  { id: "users" as const, label: "Usuários", icon: UsersRound, adminOnly: true },
  { id: "lara" as const, label: "Lara IA", icon: Sparkles, adminOnly: true },
  { id: "agenda-policies" as const, label: "Regras de Agendamento", icon: FileText, adminOnly: true },
  { id: "settings" as const, label: "Configurações", icon: Settings },
];

const comingSoonContent = {
  patients: { title: "Pacientes", description: "O gerenciamento de pacientes estará disponível em breve.", icon: UsersRound },
  doctors: { title: "Médicos", description: "O gerenciamento de médicos estará disponível em breve.", icon: Stethoscope },
  settings: { title: "Configurações", description: "As configurações avançadas estarão disponíveis em breve.", icon: Settings },
};

function ComingSoon({ view, openMobileMenu }: { view: ComingSoonView; openMobileMenu: () => void }) {
  const content = comingSoonContent[view];
  const Icon = content.icon;
  return (
    <>
      <header className="topbar">
        <div className="title-wrap">
          <button className="mobile-menu" onClick={openMobileMenu} aria-label="Abrir menu"><Menu size={21} /></button>
          <div><h1>{content.title}</h1><p>Área de gerenciamento da CEDIPI</p></div>
        </div>
      </header>
      <section className="coming-soon" aria-labelledby="coming-soon-title">
        <span><Icon size={25} /></span>
        <strong id="coming-soon-title">EM BREVE</strong>
        <p>{content.description}</p>
      </section>
    </>
  );
}

function toDateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function fromDateKey(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day, 12);
}

function todayInSaoPaulo() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const part = (type: Intl.DateTimeFormatPartTypes) => (
    parts.find((item) => item.type === type)?.value ?? ""
  );
  return fromDateKey(`${part("year")}-${part("month")}-${part("day")}`);
}

function addDays(date: Date, amount: number) {
  const next = new Date(date);
  next.setDate(next.getDate() + amount);
  return next;
}

function capitalize(value: string) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function displayDate(date: Date, includeYear = false) {
  return date.toLocaleDateString("pt-BR", {
    weekday: includeYear ? undefined : "long",
    day: "numeric",
    month: "long",
    year: includeYear ? "numeric" : undefined,
  });
}

function weekDays(date: Date) {
  const monday = addDays(date, date.getDay() === 0 ? -6 : 1 - date.getDay());
  return Array.from({ length: 5 }, (_, index) => addDays(monday, index));
}

function sourcePresentation(source: string) {
  if (source === "lara") return { label: "Lara IA", icon: Sparkles, className: "lara-ia" };
  if (source === "panel") return { label: "Recepção", icon: UserRound, className: "recepção" };
  if (source === "import") return { label: "Importação", icon: FileText, className: "importação" };
  return { label: source, icon: FileText, className: "importação" };
}

function OriginBadge({ source }: { source: string }) {
  const presentation = sourcePresentation(source);
  const Icon = presentation.icon;
  return <span className={`origin-badge origin-${presentation.className}`}><Icon size={12} strokeWidth={2.2} />{presentation.label}</span>;
}

function statusPresentation(status: string) {
  if (status === "confirmed" || status === "scheduled") return { label: "Confirmado", className: "confirmed" };
  if (status === "pending") return { label: "Aguardando confirmação", className: "pending" };
  if (status === "completed") return { label: "Concluído", className: "confirmed" };
  if (status === "no_show") return { label: "Não compareceu", className: "cancelled" };
  if (status === "failed") return { label: "Falhou", className: "cancelled" };
  return { label: "Cancelado", className: "cancelled" };
}

function StatusBadge({ status }: { status: string }) {
  const presentation = statusPresentation(status);
  return <span className={`status-badge status-${presentation.className}`}>{presentation.label}</span>;
}

export default function Home() {
  const { user } = useAuth();
  const [activeView, setActiveView] = useState<AppView>("agenda");
  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [selectedDoctorId, setSelectedDoctorId] = useState<string | null>(null);
  const [selectedDate, setSelectedDate] = useState(todayInSaoPaulo);
  const [viewMode, setViewMode] = useState<ViewMode>("day");
  const [availabilityByDate, setAvailabilityByDate] = useState<Record<string, AvailabilitySlot[]>>({});
  const [appointments, setAppointments] = useState<ApiAppointment[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedSlot, setSelectedSlot] = useState<AvailabilitySlot | null>(null);
  const [appointmentModalOpen, setAppointmentModalOpen] = useState(false);
  const [blockModalOpen, setBlockModalOpen] = useState(false);
  const [selectedBlockSlots, setSelectedBlockSlots] = useState<string[]>([]);
  const [selectedUnblocks, setSelectedUnblocks] = useState<string[]>([]);
  const [blockReason, setBlockReason] = useState("");
  const [blockSaving, setBlockSaving] = useState(false);
  const [confirmBlocks, setConfirmBlocks] = useState(false);
  const [doctorsLoading, setDoctorsLoading] = useState(true);
  const [agendaLoading, setAgendaLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [agendaError, setAgendaError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ message: string; kind: "success" | "error" } | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const submissionLock = useRef(false);

  const selectedDoctor = doctorById(doctors, selectedDoctorId);
  const selectedDoctorName = selectedDoctor?.name ?? null;
  const dateKey = toDateKey(selectedDate);
  const visibleDates = useMemo(
    () => (viewMode === "day" ? [dateKey] : weekDays(selectedDate).map(toDateKey)),
    [dateKey, selectedDate, viewMode],
  );
  const visibleDatesKey = visibleDates.join(",");
  const appointmentViews = useMemo(() => appointments.map(appointmentView), [appointments]);
  const selectedAppointment = appointmentViews.find((appointment) => appointment.id === selectedId) ?? null;
  const dayAppointments = appointmentViews.filter(
    (appointment) => appointment.doctor.id === selectedDoctorId && appointment.date === dateKey,
  );
  const configuredSlots = availabilityByDate[dateKey] ?? [];
  const availableSlots = useMemo(
    () => availableSlotsForAppointments(configuredSlots, appointments),
    [appointments, configuredSlots],
  );
  const confirmedCount = dayAppointments.filter(
    (appointment) => appointment.status === "confirmed" || appointment.status === "scheduled",
  ).length;
  const pendingCount = dayAppointments.filter((appointment) => appointment.status === "pending").length;
  const timelineItems = useMemo(() => {
    const eventItems = dayAppointments.map((appointment) => ({
      type: "appointment" as const,
      id: appointment.id,
      time: appointment.time,
      appointment,
    }));
    const appointmentStarts = new Set(dayAppointments
      .filter((appointment) => ["pending", "confirmed", "scheduled"].includes(appointment.status))
      .map((appointment) => new Date(appointment.startsAt).getTime()));
    const slotItems = configuredSlots
      .filter((slot) => !appointmentStarts.has(new Date(slot.startsAt).getTime()))
      .map((slot) => ({
      type: "slot" as const,
      id: slot.id,
      time: slotLocalParts(slot).time,
      slot,
    }));
    return [...eventItems, ...slotItems].sort(
      (left, right) => left.time.localeCompare(right.time) || left.type.localeCompare(right.type),
    );
  }, [configuredSlots, dayAppointments]);

  const showToast = useCallback((message: string, kind: "success" | "error" = "success") => {
    setToast({ message, kind });
    window.setTimeout(() => setToast(null), 3600);
  }, []);

  const loadDoctors = useCallback(async (signal?: AbortSignal) => {
    setDoctorsLoading(true);
    setAgendaError(null);
    try {
      const items = await getDoctors(signal);
      setDoctors(items);
      setSelectedDoctorId((current) => (
        items.some((doctor) => doctor.id === current) ? current : items[0]?.id ?? null
      ));
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setAgendaError("Não foi possível carregar os médicos.");
    } finally {
      if (!signal?.aborted) setDoctorsLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadDoctors(controller.signal);
    return () => controller.abort();
  }, [loadDoctors]);

  const loadAgenda = useCallback(async (signal?: AbortSignal) => {
    if (!selectedDoctorName) return;
    const dates = visibleDatesKey.split(",").filter(Boolean);
    setAgendaLoading(true);
    setAgendaError(null);
    try {
      const [slotGroups, nextAppointments] = await Promise.all([
        Promise.all(dates.map(async (date) => ({
          date,
          slots: await getAvailability(date, selectedDoctorName, signal),
        }))),
        getAppointments(signal),
      ]);
      if (signal?.aborted) return;
      setAvailabilityByDate((current) => {
        const next = { ...current };
        for (const group of slotGroups) next[group.date] = group.slots;
        return next;
      });
      setAppointments(nextAppointments);
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setAgendaError("Não foi possível carregar a agenda. Tente novamente.");
    } finally {
      if (!signal?.aborted) setAgendaLoading(false);
    }
  }, [selectedDoctorName, visibleDatesKey]);

  useEffect(() => {
    const controller = new AbortController();
    void loadAgenda(controller.signal);
    return () => controller.abort();
  }, [loadAgenda]);

  function openAppointmentModal(slot: AvailabilitySlot | null = null) {
    setFormError(null);
    setSelectedSlot(slot);
    setAppointmentModalOpen(true);
  }

  function closeAppointmentModal() {
    if (submitting) return;
    setSelectedSlot(null);
    setAppointmentModalOpen(false);
  }

  function openBlockModal() {
    setSelectedBlockSlots([]);
    setSelectedUnblocks([]);
    setBlockReason("");
    setBlockModalOpen(true);
  }

  function toggleBlockSlot(slot: AvailabilitySlot) {
    if (slot.status === "available") {
      setSelectedBlockSlots((current) => current.includes(slot.id)
        ? current.filter((id) => id !== slot.id) : [...current, slot.id]);
    } else if (slot.status === "blocked" && slot.block) {
      setSelectedUnblocks((current) => current.includes(slot.block!.id)
        ? current.filter((id) => id !== slot.block!.id) : [...current, slot.block!.id]);
    }
  }

  async function saveBlocks() {
    if (!selectedDoctorId || selectedBlockSlots.length === 0 || blockSaving) return;
    setBlockSaving(true);
    try {
      await postScheduleBlocks({
        doctorId: selectedDoctorId,
        date: dateKey,
        times: configuredSlots
          .filter((slot) => selectedBlockSlots.includes(slot.id))
          .map((slot) => slotLocalParts(slot).time),
        ...(blockReason.trim() ? { reason: blockReason.trim() } : {}),
      });
      setConfirmBlocks(false);
      setBlockModalOpen(false);
      showToast(selectedBlockSlots.length === 1 ? "Horário bloqueado." : "Horários bloqueados.");
      await loadAgenda();
    } catch (error) {
      const code = error instanceof AgendaApiError ? error.code : "request_failed";
      showToast(code === "slot_conflict"
        ? "Um dos horários mudou. A agenda foi atualizada."
        : "Não foi possível bloquear os horários.", "error");
      setConfirmBlocks(false);
      await loadAgenda();
    } finally {
      setBlockSaving(false);
    }
  }

  async function unblockSelected() {
    if (selectedUnblocks.length === 0 || blockSaving) return;
    setBlockSaving(true);
    try {
      await deleteScheduleBlocks(selectedUnblocks);
      setSelectedUnblocks([]);
      showToast(selectedUnblocks.length === 1 ? "Horário desbloqueado." : "Horários desbloqueados.");
      await loadAgenda();
    } catch {
      showToast("Não foi possível desbloquear os horários.", "error");
      await loadAgenda();
    } finally {
      setBlockSaving(false);
    }
  }

  async function createAppointment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedSlot || !acquireSubmissionLock(submissionLock)) return;

    setSubmitting(true);
    setFormError(null);
    const form = new FormData(event.currentTarget);
    const payload = buildCreateAppointmentPayload(selectedSlot, {
      name: String(form.get("patient") ?? ""),
      phone: String(form.get("phone") ?? ""),
      email: String(form.get("email") ?? ""),
      exam: String(form.get("exam") ?? ""),
    });

    try {
      await postAppointmentAndRefresh(payload, () => loadAgenda());
      setSelectedSlot(null);
      setAppointmentModalOpen(false);
      showToast("Agendamento realizado com sucesso.");
    } catch (error) {
      const code = error instanceof AgendaApiError ? error.code : "request_failed";
      const message = appointmentErrorMessage(code);
      if ([
        "slot_already_occupied",
        "slot_rejected_by_n8n",
        "appointment_in_progress",
        "horario_invalido",
        "ocupado",
        "sem_horario",
      ].includes(code)) {
        setSelectedSlot(null);
        setAppointmentModalOpen(false);
        showToast(message, "error");
        await loadAgenda();
      } else {
        setFormError(message);
      }
    } finally {
      submissionLock.current = false;
      setSubmitting(false);
    }
  }

  return (
    <div className="app-shell">
      <aside className={`sidebar ${mobileNavOpen ? "sidebar-open" : ""}`}>
        <div className="brand-row">
          <div className="brand-mark"><span>C</span></div>
          <div><strong>CEDIPI</strong><span>Diagnóstico por imagem</span></div>
          <button className="sidebar-close" onClick={() => setMobileNavOpen(false)} aria-label="Fechar menu"><X size={19} /></button>
        </div>
        <nav className="primary-nav" aria-label="Navegação principal">
          <p>MENU</p>
          {navItems.filter((item) => !("adminOnly" in item) || user.role === "admin").map((item) => {
            const Icon = item.icon;
            return <button className={item.id === activeView ? "nav-item active" : "nav-item"} key={item.label} onClick={() => { setActiveView(item.id); setMobileNavOpen(false); }}><Icon size={19} /><span>{item.label}</span></button>;
          })}
        </nav>
        <div className="sidebar-footer"><WhatsAppSidebarStatus /><AccountMenu /></div>
      </aside>
      {mobileNavOpen ? <button className="sidebar-backdrop" onClick={() => setMobileNavOpen(false)} aria-label="Fechar menu" /> : null}

      <main className={`main-content ${activeView === "conversations" ? "conversations-main" : ""}`}>
        {activeView === "conversations" ? (
          <Conversations notify={showToast} openMobileMenu={() => setMobileNavOpen(true)} />
        ) : activeView === "users" ? (
          <UsersScreen notify={showToast} openMobileMenu={() => setMobileNavOpen(true)} />
        ) : activeView === "lara" ? (
          <LaraManagement notify={showToast} openMobileMenu={() => setMobileNavOpen(true)} />
        ) : activeView === "agenda-policies" ? (
          <AgendaPolicies notify={showToast} openMobileMenu={() => setMobileNavOpen(true)} />
        ) : activeView === "agenda" ? <>
        <header className="topbar">
          <div className="title-wrap">
            <button className="mobile-menu" onClick={() => setMobileNavOpen(true)} aria-label="Abrir menu"><Menu size={21} /></button>
            <div><h1>Agenda</h1><p>Gerencie os horários e atendimentos da CEDIPI</p></div>
          </div>
          <div className="header-actions">
            <button className="button button-secondary" onClick={() => setSelectedDate(todayInSaoPaulo())}><CalendarDays size={17} /> Hoje</button>
            <button className="button button-secondary" onClick={openBlockModal} disabled={!selectedDoctor || agendaLoading}><Ban size={17} /> Bloquear horários</button>
            <button className="button button-primary" onClick={() => openAppointmentModal()} disabled={!selectedDoctor || agendaLoading}><Plus size={18} /> Novo agendamento</button>
          </div>
        </header>

        <section className="doctor-selector" aria-label="Selecionar médico">
          {doctorsLoading ? <div className="inline-state"><RefreshCw className="spin" size={16} /> Carregando médicos...</div> : doctors.map((doctor) => (
            <button key={doctor.id} className={doctor.id === selectedDoctorId ? "doctor-tab selected" : "doctor-tab"} onClick={() => setSelectedDoctorId(doctor.id)}>
              <span className="doctor-avatar">{doctorInitials(doctor.name)}</span><span><strong>{doctor.name}</strong><small>Ultrassonografia</small></span>
              {doctor.id === selectedDoctorId ? <Check className="doctor-check" size={16} /> : null}
            </button>
          ))}
          {!doctorsLoading && doctors.length === 0 ? <div className="inline-state error-state">Nenhum médico disponível.</div> : null}
        </section>

        <section className="summary-row" aria-label="Resumo da agenda">
          <div className="summary-card"><span>Agendamentos hoje</span><strong>{dayAppointments.length}</strong></div>
          <div className="summary-card"><span>Confirmados</span><strong className="text-teal">{confirmedCount}</strong></div>
          <div className="summary-card"><span>Aguardando</span><strong className="text-amber">{pendingCount}</strong></div>
          <div className="summary-card"><span>Horários disponíveis</span><strong className="text-blue">{availableSlots.length}</strong></div>
        </section>

        <section className="calendar-panel">
          <div className="calendar-toolbar">
            <div className="date-navigation">
              <button className="icon-button" onClick={() => setSelectedDate(addDays(selectedDate, viewMode === "day" ? -1 : -7))} aria-label="Data anterior"><ChevronLeft size={19} /></button>
              <div className="date-title"><CalendarDays size={18} /><strong>{capitalize(displayDate(selectedDate))}</strong></div>
              <button className="icon-button" onClick={() => setSelectedDate(addDays(selectedDate, viewMode === "day" ? 1 : 7))} aria-label="Próxima data"><ChevronRight size={19} /></button>
              <button className="today-link" onClick={() => setSelectedDate(todayInSaoPaulo())}>Hoje</button>
            </div>
            <div className="view-toggle" aria-label="Modo de visualização">
              <button className={viewMode === "day" ? "active" : ""} onClick={() => setViewMode("day")}>Dia</button>
              <button className={viewMode === "week" ? "active" : ""} onClick={() => setViewMode("week")}>Semana</button>
            </div>
          </div>

          {agendaLoading ? (
            <div className="agenda-state"><RefreshCw className="spin" size={19} /> Carregando agenda...</div>
          ) : agendaError ? (
            <div className="agenda-state error-state"><AlertTriangle size={19} /><span>{agendaError}</span><button className="button button-secondary" onClick={() => void (selectedDoctor ? loadAgenda() : loadDoctors())}>Tentar novamente</button></div>
          ) : !selectedDoctor ? (
            <div className="agenda-state">Selecione um médico para consultar a agenda.</div>
          ) : viewMode === "day" ? (
            <div className="day-view">
              <div className="agenda-head"><span>HORÁRIO</span><div><span className="head-avatar">{doctorInitials(selectedDoctor.name)}</span><span><strong>{selectedDoctor.name}</strong><small>Agenda do dia</small></span></div><span>ATENDIMENTO</span></div>
              {timelineItems.length > 0 ? (
                <div className="time-grid">
                  {timelineItems.map((item) => (
                    <div className="time-row working" key={`${item.type}-${item.id}`}>
                      <time>{item.time}</time><div className="time-line" />
                      {item.type === "appointment" ? (
                        <button className="appointment-card" onClick={() => setSelectedId(item.appointment.id)}>
                          <span className="appointment-accent" /><span className="appointment-main"><strong>{item.appointment.patientName}</strong><small>{item.appointment.examName || "Exame não informado"}</small></span>
                          <OriginBadge source={item.appointment.source} /><StatusBadge status={item.appointment.status} /><ChevronRight className="appointment-chevron" size={17} />
                        </button>
                      ) : item.slot.status === "available" ? (
                        <button className="available-slot" onClick={() => openAppointmentModal(item.slot)}><Plus size={14} /> Disponível</button>
                      ) : item.slot.status === "blocked" ? (
                        <button className="schedule-slot schedule-slot-blocked" onClick={openBlockModal}><Ban size={14} /> Bloqueado{item.slot.block?.reason ? ` · ${item.slot.block.reason}` : ""}</button>
                      ) : item.slot.status === "booked" ? (
                        <div className="schedule-slot schedule-slot-booked"><CalendarDays size={14} /> Reservado</div>
                      ) : (
                        <div className="schedule-slot schedule-slot-unavailable"><AlertTriangle size={14} /> Indisponível</div>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="agenda-state empty-state"><CalendarDays size={20} /><strong>Sem horários para esta data</strong><span>Selecione outro dia ou médico para consultar a agenda.</span></div>
              )}
            </div>
          ) : (
            <div className="week-view">
              {weekDays(selectedDate).map((day) => {
                const key = toDateKey(day);
                const dayEvents = appointmentViews.filter((item) => item.doctor.id === selectedDoctorId && item.date === key);
                const daySlots = availableSlotsForAppointments(availabilityByDate[key] ?? [], appointments);
                return (
                  <button className={`week-day ${key === dateKey ? "today" : ""}`} key={key} onClick={() => { setSelectedDate(day); setViewMode("day"); }}>
                    <div className="week-day-head"><span>{day.toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "")}</span><strong>{day.getDate()}</strong></div>
                    <div className="week-hours">{daySlots.length ? daySlots.map((slot) => <span key={slot.id}>{slotLocalParts(slot).time}</span>) : <em>Sem horários</em>}</div>
                    <div className="week-events">
                      {dayEvents.map((item) => <span className="week-event" key={item.id}><time>{item.time}</time><strong>{item.patientName}</strong><small>{item.examName || "Exame não informado"}</small></span>)}
                      {!dayEvents.length && daySlots.length > 0 ? <span className="week-empty">Horários disponíveis</span> : null}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
        </> : <ComingSoon view={activeView} openMobileMenu={() => setMobileNavOpen(true)} />}
      </main>

      {activeView === "agenda" && selectedAppointment ? (
        <div className="drawer-layer" role="dialog" aria-modal="true" aria-label="Detalhes do agendamento">
          <button className="drawer-backdrop" onClick={() => setSelectedId(null)} aria-label="Fechar detalhes" />
          <aside className="details-drawer">
            <div className="drawer-header"><div><span>DETALHES DO AGENDAMENTO</span><h2>{selectedAppointment.patientName}</h2></div><button className="icon-button" onClick={() => setSelectedId(null)} aria-label="Fechar"><X size={20} /></button></div>
            <div className="drawer-body">
              <div className="exam-highlight"><div className="exam-icon"><FileText size={19} /></div><div><span>EXAME</span><strong>{selectedAppointment.examName || "Exame não informado"}</strong></div></div>
              <div className="detail-section"><h3>Data e atendimento</h3><div className="detail-grid">
                <div><CalendarDays size={17} /><span><small>Data</small><strong>{displayDate(fromDateKey(selectedAppointment.date), true)}</strong></span></div>
                <div><Clock3 size={17} /><span><small>Horário</small><strong>{selectedAppointment.time} às {selectedAppointment.endTime}</strong></span></div>
                <div><Stethoscope size={17} /><span><small>Médico</small><strong>{selectedAppointment.doctor.name}</strong></span></div>
                <div><MessageCircle size={17} /><span><small>Telefone</small><strong>{selectedAppointment.phone}</strong></span></div>
              </div></div>
              <div className="detail-section detail-pair"><div><h3>Origem</h3><OriginBadge source={selectedAppointment.source} /></div><div><h3>Status</h3><StatusBadge status={selectedAppointment.status} /></div></div>
              <div className="detail-section"><h3>Observações</h3><p className="notes-box">{selectedAppointment.notes || "Nenhuma observação registrada."}</p></div>
            </div>
            <div className="drawer-actions"><button className="text-button" onClick={() => setSelectedId(null)}>Fechar</button></div>
          </aside>
        </div>
      ) : null}

      {activeView === "agenda" && appointmentModalOpen ? (
        <div className="modal-layer" role="dialog" aria-modal="true" aria-labelledby="new-title">
          <button className="modal-backdrop" onClick={closeAppointmentModal} aria-label="Fechar modal" />
          <div className="modal-card modal-large">
            <div className="modal-header"><div className="modal-title-icon"><CalendarDays size={20} /></div><div><h2 id="new-title">Novo agendamento</h2><p>{selectedSlot ? "Preencha os dados para reservar o horário." : "Escolha médico, data e um horário livre."}</p></div><button className="icon-button" onClick={closeAppointmentModal} aria-label="Fechar" disabled={submitting}><X size={20} /></button></div>
            {!selectedSlot ? <div className="appointment-picker">
              <div className="form-grid">
                <label className="field span-2"><span>Médico</span><select value={selectedDoctorId ?? ""} onChange={(event) => setSelectedDoctorId(event.target.value)}>{doctors.map((doctor) => <option value={doctor.id} key={doctor.id}>{doctor.name}</option>)}</select></label>
                <label className="field span-2"><span>Data</span><input type="date" min={toDateKey(todayInSaoPaulo())} value={dateKey} onChange={(event) => setSelectedDate(fromDateKey(event.target.value))} /></label>
              </div>
              <div className="slot-picker" aria-label="Horários livres">
                {agendaLoading ? <div className="inline-state"><RefreshCw className="spin" size={16} /> Carregando horários...</div> : availableSlots.length > 0 ? availableSlots.map((slot) => <button type="button" key={slot.id} onClick={() => setSelectedSlot(slot)}><Clock3 size={14} />{slotLocalParts(slot).time}</button>) : <p>Nenhum horário livre para esta seleção.</p>}
              </div>
              <div className="modal-actions"><button type="button" className="button button-secondary" onClick={closeAppointmentModal}>Cancelar</button></div>
            </div> : <form onSubmit={createAppointment}>
              <div className="selected-slot-summary" aria-label="Horário selecionado">
                <span><small>Médico</small><strong>{selectedSlot.doctor.name}</strong></span>
                <span><small>Data</small><strong>{displayDate(fromDateKey(slotLocalParts(selectedSlot).date), true)}</strong></span>
                <span><small>Horário</small><strong>{slotLocalParts(selectedSlot).time} às {slotLocalParts(selectedSlot).endTime}</strong></span>
              </div>
              <div className="form-grid">
                <label className="field span-2"><span>Paciente</span><div className="input-wrap"><UserRound size={17} /><input name="patient" placeholder="Nome completo do paciente" required autoFocus disabled={submitting} /></div></label>
                <label className="field span-2"><span>Telefone</span><div className="input-wrap"><MessageCircle size={17} /><input name="phone" inputMode="tel" placeholder="(00) 00000-0000" required disabled={submitting} /></div></label>
                <label className="field span-2"><span>E-mail <small>(opcional)</small></span><input name="email" type="email" placeholder="paciente@exemplo.com" disabled={submitting} /></label>
                <label className="field span-2"><span>Exame</span><input name="exam" placeholder="Nome do exame" required disabled={submitting} /></label>
                {formError ? <p className="form-error span-4" role="alert">{formError}</p> : null}
              </div>
              <div className="modal-actions"><button type="button" className="button button-secondary" onClick={() => setSelectedSlot(null)} disabled={submitting}>Voltar</button><button type="submit" className="button button-primary" disabled={submitting}>{submitting ? <RefreshCw className="spin" size={17} /> : <Check size={18} />}{submitting ? "Confirmando..." : "Confirmar agendamento"}</button></div>
            </form>
            }
          </div>
        </div>
      ) : null}

      {activeView === "agenda" && blockModalOpen ? (
        <div className="modal-layer" role="dialog" aria-modal="true" aria-labelledby="block-title">
          <button className="modal-backdrop" onClick={() => { if (!blockSaving) setBlockModalOpen(false); }} aria-label="Fechar bloqueios" />
          <div className="modal-card modal-large">
            <div className="modal-header"><div className="modal-title-icon"><Ban size={20} /></div><div><h2 id="block-title">Bloquear horários</h2><p>{selectedDoctor?.name} · {displayDate(selectedDate, true)}</p></div><button className="icon-button" onClick={() => setBlockModalOpen(false)} aria-label="Fechar" disabled={blockSaving}><X size={20} /></button></div>
            <div className="block-editor">
              <p>Selecione horários livres para bloquear ou horários bloqueados para liberar.</p>
              <div className="form-grid block-filters">
                <label className="field span-2"><span>Médico</span><select value={selectedDoctorId ?? ""} onChange={(event) => { setSelectedDoctorId(event.target.value); setSelectedBlockSlots([]); setSelectedUnblocks([]); }}>{doctors.map((doctor) => <option value={doctor.id} key={doctor.id}>{doctor.name}</option>)}</select></label>
                <label className="field span-2"><span>Data</span><input type="date" min={toDateKey(todayInSaoPaulo())} value={dateKey} onChange={(event) => { setSelectedDate(fromDateKey(event.target.value)); setSelectedBlockSlots([]); setSelectedUnblocks([]); }} /></label>
              </div>
              <div className="block-slot-grid">
                {configuredSlots.map((slot) => {
                  const blockSelected = selectedBlockSlots.includes(slot.id);
                  const unblockSelected = !!slot.block && selectedUnblocks.includes(slot.block.id);
                  const selectable = slot.status === "available" || (slot.status === "blocked" && !!slot.block);
                  return <button type="button" key={slot.id} disabled={!selectable || blockSaving} className={`${slot.status} ${blockSelected || unblockSelected ? "selected" : ""}`} onClick={() => toggleBlockSlot(slot)}><strong>{slotLocalParts(slot).time}</strong><span>{slot.status === "available" ? "Livre" : slot.status === "blocked" ? "Bloqueado" : slot.status === "booked" ? "Reservado" : "Indisponível"}</span></button>;
                })}
              </div>
              {configuredSlots.length === 0 ? <div className="inline-state">Não há grade de atendimento nesta data.</div> : null}
              <label className="field"><span>Motivo do bloqueio <small>(opcional)</small></span><textarea value={blockReason} maxLength={500} onChange={(event) => setBlockReason(event.target.value)} placeholder="Ex.: reunião, manutenção ou ausência" disabled={blockSaving} /></label>
              <div className="modal-actions">
                <button type="button" className="button button-secondary" onClick={() => setBlockModalOpen(false)} disabled={blockSaving}>Cancelar</button>
                {selectedUnblocks.length > 0 ? <button type="button" className="button button-secondary" onClick={() => void unblockSelected()} disabled={blockSaving}>{blockSaving ? <RefreshCw className="spin" size={17} /> : <Check size={17} />} Desbloquear ({selectedUnblocks.length})</button> : null}
                <button type="button" className="button button-primary" onClick={() => setConfirmBlocks(true)} disabled={selectedBlockSlots.length === 0 || blockSaving}><Ban size={17} /> Bloquear ({selectedBlockSlots.length})</button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {confirmBlocks ? <div className="modal-layer modal-top" role="alertdialog" aria-modal="true" aria-labelledby="confirm-block-title">
        <button className="modal-backdrop" onClick={() => { if (!blockSaving) setConfirmBlocks(false); }} aria-label="Cancelar confirmação" />
        <div className="modal-card confirm-card"><div className="danger-icon"><Ban size={22} /></div><h2 id="confirm-block-title">Confirmar bloqueio?</h2><p>Bloquear {selectedBlockSlots.length} horário(s) de {selectedDoctor?.name} em {dateKey}?</p><div className="confirm-slot-times">{configuredSlots.filter((slot) => selectedBlockSlots.includes(slot.id)).map((slot) => <span key={slot.id}>{slotLocalParts(slot).time}</span>)}</div><div className="modal-actions"><button className="button button-secondary" onClick={() => setConfirmBlocks(false)} disabled={blockSaving}>Voltar</button><button className="button button-primary" onClick={() => void saveBlocks()} disabled={blockSaving}>{blockSaving ? <RefreshCw className="spin" size={17} /> : <Ban size={17} />} Confirmar</button></div></div>
      </div> : null}

      {toast ? <div className={`toast toast-${toast.kind}`} role="status"><span>{toast.kind === "success" ? <Check size={16} /> : <AlertTriangle size={16} />}</span>{toast.message}</div> : null}
    </div>
  );
}
