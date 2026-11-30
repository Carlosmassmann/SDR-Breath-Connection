import Link from "next/link";
import { OfferingForm } from "../OfferingForm";

export default function NovaOferta() {
  return (
    <>
      <div className="page-head">
        <div>
          <Link href="/painel/agenda" className="small">← Eventos e formações</Link>
          <h1>Novo evento ou formação</h1>
        </div>
      </div>
      <OfferingForm />
    </>
  );
}
