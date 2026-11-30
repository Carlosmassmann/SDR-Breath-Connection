export const STAGES = {
  novo: "Novo",
  qualificando: "Qualificando",
  interessado: "Interessado",
  pronto_para_comprar: "Pronto p/ comprar",
  aluno: "Aluno",
  descartado: "Descartado",
} as const;

export const INTERESTS = {
  sono: "Sono",
  ansiedade: "Ansiedade",
  leveza: "Leveza / energia",
  ciclo_menstrual: "Ciclo menstrual",
  detox: "Detox",
  comunidade: "Comunidade",
  retiro: "Retiro",
  suporte: "Suporte",
  outro: "Outro",
} as const;

export const LEAD_STATUS = {
  ai: "IA atendendo",
  human: "Com humano",
  optout: "Saiu da lista",
} as const;

export const label = (map: Record<string, string>, k: string | null | undefined) => (k ? map[k] ?? k : "—");

export function fmtDateTime(iso: string | null | undefined) {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function fmtDate(d: string | null | undefined) {
  return d ? d.split("-").reverse().join("/") : "";
}

export function fmtPhone(p: string) {
  const m = /^55(\d{2})(\d{4,5})(\d{4})$/.exec(p);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : p;
}

export const brl = (v: number | null | undefined) =>
  v == null ? "—" : Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
