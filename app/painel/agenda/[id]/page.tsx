import Link from "next/link";
import { notFound } from "next/navigation";
import { getOffering } from "@/lib/catalog";
import { OfferingForm } from "../OfferingForm";

export default async function EditarOferta({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const o = await getOffering(id);
  if (!o) notFound();
  return (
    <>
      <div className="page-head">
        <div>
          <Link href="/painel/agenda" className="small">← Eventos e formações</Link>
          <h1>{o.title}</h1>
        </div>
      </div>
      <OfferingForm o={o} />
    </>
  );
}
