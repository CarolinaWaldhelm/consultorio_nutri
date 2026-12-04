// Envio pela Nutrium com a extensão do Chrome "Consultório Nutri → Nutrium" (pasta extensao-nutrium/).
// O site copia a mensagem (como sempre) e, se a extensão estiver instalada, pede para ela abrir a Nutrium, clicar em
// "Enviar mensagem", escolher o paciente e preencher assunto e mensagem. Quem clica em enviar é sempre a nutricionista.
import { supabase, run } from './db.js';
import { copyOrShow } from './prompts.js';
import { toPlain } from './richtext.js';

/** Assuntos padrão de cada tipo de mensagem (editáveis em Configurações, chave nutrium_subjects). */
export const DEFAULT_SUBJECTS = {
  questionario: 'Questionário semanal',
  questionario_lembrete: 'Lembrete: questionário semanal',
  consulta_lembrete: 'Lembrete de consulta',
  retorno: 'Vamos agendar seu retorno?',
  cancelou: 'Remarcar consulta',
  faltou: 'Sua consulta de hoje',
  recomendacoes: 'Recomendações',
};
export const SUBJECT_LABELS = {
  questionario: 'Questionário semanal',
  consulta_lembrete: 'Lembrete de consulta',
  retorno: 'Mensagem de retorno (sem consulta remarcada)',
  cancelou: 'Quem cancelou a consulta',
  faltou: 'Quem faltou',
  recomendacoes: 'Recomendações do paciente',
};

let subjects = null;
export async function loadSubjects() {
  if (subjects) return subjects;
  try {
    const rows = await run(supabase.from('app_settings').select('*').eq('key', 'nutrium_subjects'));
    subjects = { ...DEFAULT_SUBJECTS, ...(rows[0]?.value || {}) };
  } catch { subjects = { ...DEFAULT_SUBJECTS }; }
  return subjects;
}
export function setSubjectsCache(v) { subjects = { ...DEFAULT_SUBJECTS, ...v }; }

/** A extensão marca a página quando está instalada. */
export const hasNutriumExt = () => !!document.documentElement.dataset.cnNutriumExt;

/**
 * Copia a mensagem e, com a extensão instalada, pede para ela preencher o "Enviar mensagem" da Nutrium.
 * kind: tipo da mensagem (escolhe o assunto). Devolve true se a extensão recebeu o pedido.
 */
export async function deliverNutrium({ name, kind, text }) {
  text = toPlain(text); // chat da Nutrium é texto simples: sem as marcas de formatação, tópicos com "•"
  await copyOrShow(text);
  if (!hasNutriumExt()) return false;
  const subj = await loadSubjects();
  window.postMessage({ source: 'consultorio-nutri', type: 'nutrium-send', name, subject: subj[kind] || '', text }, location.origin);
  return true;
}
