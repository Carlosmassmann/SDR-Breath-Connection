import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { checkPassword, isAuthed, SESSION_COOKIE, sessionToken } from "@/lib/auth";
import "../painel/painel.css";

export const metadata = { title: "Entrar · Painel Breath Connection" };

async function login(formData: FormData) {
  "use server";
  const pass = String(formData.get("password") ?? "");
  await new Promise((r) => setTimeout(r, 400)); // freio contra tentativa e erro
  if (!checkPassword(pass)) redirect("/login?erro=1");
  (await cookies()).set(SESSION_COOKIE, sessionToken(), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
  redirect("/painel/leads");
}

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ erro?: string }> }) {
  if (await isAuthed()) redirect("/painel/leads");
  const { erro } = await searchParams;
  return (
    <main className="login">
      <form action={login} className="card login-card">
        <div className="brand">
          <span className="brand-dot" /> Breath Connection
        </div>
        <h1>Painel da equipe</h1>
        <label>
          Senha
          <input type="password" name="password" autoFocus required autoComplete="current-password" />
        </label>
        {erro && <p className="error">Senha incorreta.</p>}
        <button className="btn primary" type="submit">Entrar</button>
      </form>
    </main>
  );
}
