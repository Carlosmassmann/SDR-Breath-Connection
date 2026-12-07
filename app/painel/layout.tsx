import { requireAuth } from "@/lib/auth";
import { getPauseState } from "@/lib/guard";
import { logout, pauseSaraAction, resumeSaraAction } from "./actions";
import { ConfirmButton, NavLink } from "./ui";
import "./painel.css";

export const metadata = { title: "Painel · Breath Connection" };
export const dynamic = "force-dynamic";

export default async function PainelLayout({ children }: { children: React.ReactNode }) {
  await requireAuth();
  const pause = await getPauseState().catch(() => ({ paused: false }) as { paused: boolean; reason?: string; at?: string });
  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-dot" /> Breath Connection
        </div>
        <nav>
          <NavLink href="/painel/leads">Leads</NavLink>
          <NavLink href="/painel/agenda">Eventos e formações</NavLink>
          <NavLink href="/painel/acervo">Acervo da IA</NavLink>
        </nav>
        <div className="logout" style={{ display: "flex", flexDirection: "column", gap: 8, alignItems: "flex-start" }}>
          {!pause.paused && (
            <form action={pauseSaraAction}>
              <ConfirmButton className="btn ghost small" message="Pausar a Sara para TODOS os contatos? Nenhuma mensagem automática será enviada até alguém retomar.">
                Pausar Sara (geral)
              </ConfirmButton>
            </form>
          )}
          <form action={logout}>
            <button className="btn ghost small" type="submit">Sair</button>
          </form>
        </div>
      </aside>
      <main className="content">
        {pause.paused && (
          <div className="notice warn" style={{ display: "flex", gap: 12, alignItems: "center", justifyContent: "space-between" }}>
            <span>
              ⚠️ <b>Sara pausada para todos os contatos.</b> {pause.reason}
              {pause.at ? ` (${new Date(pause.at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })})` : ""}. Nenhuma
              mensagem automática está sendo enviada.
            </span>
            {process.env.SARA_PAUSED !== "1" && (
              <form action={resumeSaraAction}>
                <ConfirmButton className="btn primary small" message="Retomar a Sara? Confira antes se o motivo da pausa foi resolvido.">
                  Retomar Sara
                </ConfirmButton>
              </form>
            )}
          </div>
        )}
        {children}
      </main>
    </div>
  );
}
