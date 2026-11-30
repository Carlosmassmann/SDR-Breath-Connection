import Link from "next/link";
import { fullPromptPreview } from "@/lib/prompt";

export default async function OQueAIaVe() {
  const text = await fullPromptPreview();
  return (
    <>
      <div className="page-head">
        <div>
          <Link href="/painel/acervo" className="small">← Acervo</Link>
          <h1>O que a IA vê</h1>
          <p className="muted" style={{ margin: 0 }}>
            Instruções completas que a IA recebe a cada conversa: regras, tom de voz, agenda atual e acervo.
            {" "}{text.length.toLocaleString("pt-BR")} caracteres (~{Math.ceil(text.length / 4).toLocaleString("pt-BR")} tokens).
          </p>
        </div>
      </div>
      <pre className="preview">{text}</pre>
    </>
  );
}
