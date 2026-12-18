import { Suspense } from "react";
import { notFound } from "next/navigation";
import ShoppingListClient from "@/components/ShoppingListClient";

export default function ShoppingListPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={<p className="min-h-screen bg-[#0C0D10] px-5 pt-8 text-center text-[13px] text-[#F1F5F9]/55">Loading shopping list…</p>}>
      <ShoppingContent params={params} />
    </Suspense>
  );
}

async function ShoppingContent({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const planId = Number(id);
  if (!Number.isSafeInteger(planId) || planId < 1) notFound();
  return <ShoppingListClient planId={planId} />;
}
