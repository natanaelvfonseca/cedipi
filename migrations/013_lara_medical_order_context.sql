-- Persist only catalog codes from the medical order, never the attachment itself.
ALTER TABLE lara_conversation_state ADD COLUMN medical_order_codes text[] NOT NULL DEFAULT ARRAY[]::text[];
ALTER TABLE lara_conversation_state DROP CONSTRAINT lara_conversation_state_state_check;
ALTER TABLE lara_conversation_state ADD CONSTRAINT lara_conversation_state_state_check
  CHECK (state IN ('idle','awaiting_exam','awaiting_date','awaiting_slot','awaiting_name','awaiting_confirmation','awaiting_medical_order'));
