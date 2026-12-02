"use client";

import { usePathname } from "next/navigation";
import Link from "next/link";
import { useFormStatus } from "react-dom";
import { useState } from "react";
import { createPdfUploadUrl } from "./actions";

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

/** Upload de PDF direto para o Storage do Supabase; preenche os campos ocultos do formulário. */
export function PdfUpload({ url, name }: { url?: string | null; name?: string | null }) {
  const [cur, setCur] = useState({ url: url ?? "", name: name ?? "" });
  const [status, setStatus] = useState("");
  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.type && file.type !== "application/pdf") return setStatus("Envie um arquivo PDF.");
    if (file.size > 50 * 1024 * 1024) return setStatus("O PDF passa de 50 MB.");
    setStatus(`Enviando ${(file.size / 1024 / 1024).toFixed(1)} MB…`);
    try {
      const { signedUrl, publicUrl } = await createPdfUploadUrl(file.name);
      const form = new FormData();
      form.append("cacheControl", "3600");
      form.append("", file);
      const res = await fetch(signedUrl, { method: "PUT", body: form, headers: { "x-upsert": "false" } });
      if (!res.ok) throw new Error(await res.text());
      setCur({ url: publicUrl, name: file.name });
      setStatus("PDF enviado. Clique em Salvar para confirmar.");
    } catch (err) {
      setStatus(`Erro no envio: ${(err as Error).message.slice(0, 200)}`);
    }
  }
  return (
    <div className="stack" style={{ gap: 8 }}>
      <input type="hidden" name="welcome_pdf_url" value={cur.url} />
      <input type="hidden" name="welcome_pdf_name" value={cur.name} />
      {cur.url ? (
        <div className="row">
          <span className="badge green">PDF</span>
          <a href={cur.url} target="_blank" rel="noreferrer">{cur.name || "ver PDF"}</a>
          <button type="button" className="btn small ghost" onClick={() => { setCur({ url: "", name: "" }); setStatus("PDF removido. Clique em Salvar para confirmar."); }}>
            Remover
          </button>
        </div>
      ) : (
        <span className="muted small">Nenhum PDF.</span>
      )}
      <input type="file" accept="application/pdf,.pdf" onChange={onFile} />
      {status && <span className="small muted">{status}</span>}
    </div>
  );
}
