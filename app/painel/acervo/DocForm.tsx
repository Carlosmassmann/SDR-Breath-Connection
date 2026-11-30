import Link from "next/link";
import { DOC_CATEGORIES, KnowledgeDoc, Offering } from "@/lib/catalog";
import { deleteDoc, saveDoc } from "../actions";
import { CharCount, ConfirmButton, SubmitButton } from "../ui";

export function DocForm({ d, offerings, category }: { d?: KnowledgeDoc; offerings: Offering[]; category?: string }) {
  const save = saveDoc.bind(null, d?.id ?? null);
  return (
    <>
      <form action={save} className="card stack">
        <div className="grid-3">
          <label style={{ gridColumn: "span 1" }}>
            Título
            <input name="title" required defaultValue={d?.title} placeholder="Ex.: Tom de voz da Breath" />
          </label>
          <label>
            Categoria
            <select name="category" defaultValue={d?.category ?? category ?? "produto"}>
              {Object.entries(DOC_CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          <label>
            Sobre (opcional)
            <select name="offering_id" defaultValue={d?.offering_id ?? ""}>
              <option value="">—</option>
              {offerings.map((o) => <option key={o.id} value={o.id}>{o.title}</option>)}
            </select>
          </label>
        </div>
        <label>
          <span className="row" style={{ justifyContent: "space-between" }}>
            Conteúdo <CharCount targetId="doc-content" />
          </span>
          <textarea id="doc-content" name="content" className="big" defaultValue={d?.content ?? ""} />
        </label>
        <label className="check">
          <input type="checkbox" name="active" defaultChecked={d ? d.active : true} /> A IA usa este texto
        </label>
        <div className="row">
          <SubmitButton>Salvar</SubmitButton>
          <Link className="btn ghost" href="/painel/acervo">Cancelar</Link>
        </div>
      </form>

      {d && (
        <form action={deleteDoc.bind(null, d.id)} style={{ marginTop: 24 }}>
          <ConfirmButton message={`Excluir "${d.title}"? Isso não pode ser desfeito. (Para só tirar da IA, desmarque "A IA usa este texto".)`}>
            Excluir
          </ConfirmButton>
        </form>
      )}
    </>
  );
}
