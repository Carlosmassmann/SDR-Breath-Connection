import { requireAuth } from "@/lib/auth";
import { logout } from "./actions";
import { NavLink } from "./ui";
import "./painel.css";

export const metadata = { title: "Painel · Breath Connection" };
export const dynamic = "force-dynamic";

export default async function PainelLayout({ children }: { children: React.ReactNode }) {
  await requireAuth();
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
        <form action={logout} className="logout">
          <button className="btn ghost small" type="submit">Sair</button>
        </form>
      </aside>
      <main className="content">{children}</main>
    </div>
  );
}
