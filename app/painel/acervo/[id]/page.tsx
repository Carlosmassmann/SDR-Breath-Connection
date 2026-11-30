import Link from "next/link";
import { notFound } from "next/navigation";
import { getDoc, listOfferings } from "@/lib/catalog";
import { DocForm } from "../DocForm";

export default async function EditarDoc({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [d, offerings] = await Promise.all([getDoc(id), listOfferings().catch(() => [])]);
  if (!d) notFound();
  return (
    <>
      <div className="page-head">
        <div>
          <Link href="/painel/acervo" className="small">← Acervo</Link>
          <h1>{d.title}</h1>
        </div>
      </div>
      <DocForm d={d} offerings={offerings} />
    </>
  );
}
