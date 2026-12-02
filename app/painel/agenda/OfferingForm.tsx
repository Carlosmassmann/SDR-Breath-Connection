import Link from "next/link";
import { MODALITIES, Offering, OFFERING_KINDS, OFFERING_STATUS } from "@/lib/catalog";
import { deleteOffering, saveOffering } from "../actions";
import { ConfirmButton, PdfUpload, SubmitButton } from "../ui";
import { DEFAULT_WELCOME, WELCOME_VARS } from "@/lib/welcome";

export function OfferingForm({ o }: { o?: Offering }) {
  const save = saveOffering.bind(null, o?.id ?? null);
  const price = o?.price != null ? Number(o.price).toLocaleString("pt-BR", { minimumFractionDigits: 2 }) : "";
  return (
    <>
      <form action={save} className="stack">
        <div className="card stack">
          <h2>Básico</h2>
          <label>Nome<input name="title" required defaultValue={o?.title} placeholder="Ex.: Retiro Réveillon Breath Connection" /></label>
          <div className="grid-3">
            <label>
              Tipo
              <select name="kind" defaultValue={o?.kind ?? "evento"}>
                {Object.entries(OFFERING_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            <label>
              Modalidade
              <select name="modality" defaultValue={o?.modality ?? "presencial"}>
                {Object.entries(MODALITIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            <label>
              Status
              <select name="status" defaultValue={o?.status ?? "rascunho"}>
                {Object.entries(OFFERING_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
          </div>
        </div>

        <div className="card stack">
          <h2>Quando e onde</h2>
          <div className="grid-2">
            <label>Data de início<input type="date" name="start_date" defaultValue={o?.start_date ?? ""} /></label>
            <label>Data de término<span className="hint">Deixe vazio se for um dia só</span><input type="date" name="end_date" defaultValue={o?.end_date ?? ""} /></label>
          </div>
          <label>Horários / programação<span className="hint">Ex.: check-in 15h do dia 28, saída 12h do dia 01</span><textarea name="schedule" rows={3} defaultValue={o?.schedule ?? ""} /></label>
          <div className="grid-2">
            <label>Local<input name="location" defaultValue={o?.location ?? ""} placeholder="Ex.: Pousada X" /></label>
            <label>Cidade / UF<input name="city" defaultValue={o?.city ?? ""} placeholder="Ex.: Praia do Rosa, Imbituba/SC" /></label>
          </div>
        </div>

        <div className="card stack">
          <h2>Valor e vagas</h2>
          <div className="grid-3">
            <label>Valor (R$)<input name="price" inputMode="decimal" defaultValue={price} placeholder="1.497,00" /></label>
            <label>Total de vagas<input name="total_spots" type="number" min={0} defaultValue={o?.total_spots ?? ""} /></label>
            <label>Vagas restantes<span className="hint">Vazio = igual ao total</span><input name="spots_left" type="number" min={0} defaultValue={o?.spots_left ?? ""} /></label>
          </div>
          <label>Condições e o que está incluso<span className="hint">Parcelamento, lote, hospedagem, alimentação…</span><textarea name="price_notes" rows={3} defaultValue={o?.price_notes ?? ""} /></label>
          <label>Link de inscrição / compra<input name="purchase_url" type="url" defaultValue={o?.purchase_url ?? ""} placeholder="https://" /></label>
        </div>

        <div className="card stack">
          <h2>Para a IA</h2>
          <label>Descrição<span className="hint">O que é, para quem é, o que a pessoa vive lá. Material longo (transcrições) vai no Acervo.</span><textarea name="description" rows={5} defaultValue={o?.description ?? ""} /></label>
          <label>Orientações para a IA<span className="hint">Ex.: &quot;Sempre qualificar e passar para humano fechar&quot;, &quot;Não oferecer para quem nunca praticou&quot;</span><textarea name="ai_notes" rows={3} defaultValue={o?.ai_notes ?? ""} /></label>
        </div>

        <div className="card stack">
          <h2>Boas-vindas do anúncio</h2>
          <p className="muted small" style={{ margin: 0 }}>
            Enviada automaticamente a quem chega pelo anúncio (só para Retiro). Cada bloco separado por linha em branco vira uma mensagem.
            Depois do texto, vai o PDF.
          </p>
          <label>
            Mensagem
            <span className="hint">Variáveis: {WELCOME_VARS}. Deixe vazio para usar o modelo padrão.</span>
            <textarea name="welcome_message" rows={7} defaultValue={o?.welcome_message ?? ""} placeholder={DEFAULT_WELCOME} />
          </label>
          <label>
            PDF com as informações
            <span className="hint">Até 50 MB.</span>
          </label>
          <PdfUpload url={o?.welcome_pdf_url} name={o?.welcome_pdf_name} />
        </div>

        <div className="row">
          <SubmitButton>Salvar</SubmitButton>
          <Link className="btn ghost" href="/painel/agenda">Cancelar</Link>
        </div>
      </form>

      {o && (
        <form action={deleteOffering.bind(null, o.id)} style={{ marginTop: 24 }}>
          <ConfirmButton message={`Excluir "${o.title}"? Isso não pode ser desfeito. (Para só esconder da IA, mude o status para Encerrado.)`}>
            Excluir
          </ConfirmButton>
        </form>
      )}
    </>
  );
}
