import Link from "next/link";
import { listOfferings } from "@/lib/catalog";
import { DocForm } from "../DocForm";

export default async function NovoDoc({ searchParams }: { searchParams: Promise<{ cat?: string }> }) {
  const { cat } = await searchParams;
  const offerings = await listOfferings().catch(() => []);
  return (
    <>
      <div className="page-head">
        <div>
          <Link href="/painel/acervo" className="small">← Acervo</Link>
          <h1>Novo texto no acervo</h1>
          <p className="muted" style={{ margin: 0 }}>
            Escreva como explicaria para alguém novo da equipe. Datas, valores e vagas ficam em Eventos e formações, não aqui.
          </p>
        </div>
      </div>
      <DocForm offerings={offerings} category={cat} />
    </>
  );
}
