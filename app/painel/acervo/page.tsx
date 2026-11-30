import Link from "next/link";
import { DOC_CATEGORIES, KnowledgeDoc, listDocs, listOfferings, Offering } from "@/lib/catalog";
import { fmtDateTime } from "@/lib/labels";
import { toggleDoc, uploadDocs } from "../actions";
import { SubmitButton } from "../ui";

/** Acima disso a IA fica lenta e cara; hora de resumir os materiais. */
const BUDGET_CHARS = 600_000;

export default async function AcervoPage({
  searchParams,
}: {
  searchParams: Promise<{ salvo?: string; enviados?: string; ignorados?: string; cat?: string }>;
}) {
  const sp = await searchParams;
  let docs: KnowledgeDoc[];
  let offerings: Offering[];
  try {
    [docs, offerings] = await Promise.all([listDocs(), listOfferings()]);
  } catch (e) {
    return <p className="error">Erro ao carregar: {(e as Error).message}. Você já rodou o supabase/painel.sql?</p>;
  }
  const offerTitle = new Map(offerings.map((o) => [o.id, o.title]));
  const activeChars = docs.filter((d) => d.active).reduce((n, d) => n + d.content.length, 0);
  const pct = Math.min(100, Math.round((activeChars / BUDGET_CHARS) * 100));
  const list = sp.cat ? docs.filter((d) => d.category === sp.cat) : docs;
  const catCount: Record<string, number> = {};
  for (const d of docs) catCount[d.category] = (catCount[d.category] ?? 0) + 1;
  const hasTone = docs.some((d) => d.category === "tom_de_voz" && d.active);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Acervo da IA</h1>
          <p className="muted" style={{ margin: 0 }}>
            Tudo o que a IA estuda: tom de voz, produtos, formações, transcrições de vídeos, objeções, regras.
          </p>
        </div>
        <div className="row">
          <Link className="btn ghost" href="/painel/acervo/ia">O que a IA vê</Link>
          <Link className="btn primary" href="/painel/acervo/novo">+ Novo texto</Link>
        </div>
      </div>

      {sp.salvo && <div className="notice">Salvo. A IA passa a usar em até 1 minuto.</div>}
      {sp.enviados && (
        <div className={`notice ${Number(sp.ignorados) ? "warn" : ""}`}>
          {sp.enviados} arquivo(s) adicionados ao acervo.
          {Number(sp.ignorados) ? ` ${sp.ignorados} ignorado(s): só aceito .txt, .md, .csv, .srt e .vtt.` : ""}
        </div>
      )}
      {!hasTone && docs.length > 0 && (
        <div className="notice warn">
          Ainda não há nenhum texto de <b>Tom de voz</b>. Vale criar um com o jeito de falar da Breath (expressões, o que evitar, exemplos de respostas).
        </div>
      )}

      <div className="grid-2" style={{ marginBottom: 16 }}>
        <form action={uploadDocs} className="card stack">
          <h2>Subir arquivos</h2>
          <p className="muted small" style={{ margin: 0 }}>
            Selecione vários de uma vez (.txt, .md, .srt, .vtt). Cada arquivo vira um item; dá para editar depois.
          </p>
          <input type="file" name="files" multiple accept=".txt,.md,.markdown,.csv,.srt,.vtt,text/plain,text/markdown" required />
          <div className="grid-2">
            <label>
              Categoria
              <select name="category" defaultValue="transcricao">
                {Object.entries(DOC_CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            <label>
              Sobre (opcional)
              <select name="offering_id" defaultValue="">
                <option value="">—</option>
                {offerings.map((o) => <option key={o.id} value={o.id}>{o.title}</option>)}
              </select>
            </label>
          </div>
          <SubmitButton>Enviar</SubmitButton>
        </form>

        <div className="card stack">
          <h2>Tamanho do acervo ativo</h2>
          <div>
            <b style={{ fontSize: 20 }}>{activeChars.toLocaleString("pt-BR")}</b>
            <span className="muted"> caracteres · ~{Math.ceil(activeChars / 4).toLocaleString("pt-BR")} tokens</span>
            <div className={`meter ${pct > 80 ? "warn" : ""}`}><i style={{ width: `${pct}%` }} /></div>
          </div>
          <p className="muted small" style={{ margin: 0 }}>
            A IA lê o acervo inteiro a cada conversa. Quanto maior, mais lenta e cara fica cada resposta.
            {pct > 80
              ? " Está chegando no limite recomendado: desative transcrições repetidas ou troque por resumos."
              : " Transcrições brutas têm muita repetição; quando possível, prefira resumos por produto."}
          </p>
        </div>
      </div>

      <div className="filters">
        <Link className={`btn small ${!sp.cat ? "primary" : ""}`} href="/painel/acervo">Todos ({docs.length})</Link>
        {Object.entries(DOC_CATEGORIES)
          .filter(([k]) => catCount[k])
          .map(([k, v]) => (
            <Link key={k} className={`btn small ${sp.cat === k ? "primary" : ""}`} href={`/painel/acervo?cat=${k}`}>
              {v} ({catCount[k]})
            </Link>
          ))}
      </div>

      <div className="card table-card">
        {list.length === 0 ? (
          <div className="empty">
            Acervo vazio. Enquanto isso, a IA usa a base inicial que está no código (lib/knowledge.ts).
          </div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Título</th>
                <th>Categoria</th>
                <th>Tamanho</th>
                <th>Atualizado</th>
                <th>IA usa?</th>
              </tr>
            </thead>
            <tbody>
              {list.map((d) => (
                <tr key={d.id} className="doc-row">
                  <td>
                    <Link href={`/painel/acervo/${d.id}`}><b>{d.title}</b></Link>
                    {d.offering_id && offerTitle.get(d.offering_id) && (
                      <div className="muted small">sobre: {offerTitle.get(d.offering_id)}</div>
                    )}
                  </td>
                  <td><span className={`badge ${d.category === "tom_de_voz" ? "amber" : ""}`}>{DOC_CATEGORIES[d.category]}</span></td>
                  <td className="muted">{d.content.length.toLocaleString("pt-BR")} car.</td>
                  <td className="muted">{fmtDateTime(d.updated_at)}</td>
                  <td>
                    <form action={toggleDoc.bind(null, d.id, !d.active)}>
                      <button type="submit" className={`badge ${d.active ? "green" : ""}`} style={{ border: 0, cursor: "pointer" }} title="Clique para alternar">
                        {d.active ? "Sim" : "Não"}
                      </button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
