"use client";

import { usePathname } from "next/navigation";
import Link from "next/link";
import { useFormStatus } from "react-dom";

export function NavLink({ href, children }: { href: string; children: React.ReactNode }) {
  const path = usePathname();
  const active = path === href || path.startsWith(href + "/");
  return (
    <Link href={href} className={active ? "nav-link active" : "nav-link"}>
      {children}
    </Link>
  );
}

export function SubmitButton({ children, className = "btn primary" }: { children: React.ReactNode; className?: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={className} disabled={pending}>
      {pending ? "Salvando…" : children}
    </button>
  );
}

/** Botão que pede confirmação antes de enviar o formulário. */
export function ConfirmButton({
  children,
  message,
  className = "btn danger",
}: {
  children: React.ReactNode;
  message: string;
  className?: string;
}) {
  return (
    <button
      type="submit"
      className={className}
      onClick={(e) => {
        if (!confirm(message)) e.preventDefault();
      }}
    >
      {children}
    </button>
  );
}

/** Contador de caracteres ao vivo para o textarea do acervo. */
export function CharCount({ targetId }: { targetId: string }) {
  return (
    <span
      className="muted small"
      ref={(el) => {
        if (!el) return;
        const ta = document.getElementById(targetId) as HTMLTextAreaElement | null;
        if (!ta) return;
        const upd = () => {
          const n = ta.value.length;
          el.textContent = `${n.toLocaleString("pt-BR")} caracteres · ~${Math.ceil(n / 4).toLocaleString("pt-BR")} tokens`;
        };
        upd();
        ta.oninput = upd;
      }}
    />
  );
}
