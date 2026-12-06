import { Suspense } from "react";
import { Game, GameSkeleton } from "@/ui/game";

export default function SessionPage({ params }: PageProps<"/s/[id]">) {
  return (
    <main className="mx-auto w-full max-w-2xl px-6 py-10">
      <Suspense fallback={<GameSkeleton />}>
        <SessionGame params={params} />
      </Suspense>
    </main>
  );
}

async function SessionGame({
  params,
}: {
  params: PageProps<"/s/[id]">["params"];
}) {
  const { id } = await params;
  return <Game id={id} />;
}
