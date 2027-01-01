"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

const quickstartPath = "/docs/getting-started";

/** Keeps old beginner-guide links working after its content moved to Quickstart. */
export default function StartHereRedirect() {
  const router = useRouter();

  useEffect(() => {
    router.replace(quickstartPath);
  }, [router]);

  return (
    <main id="nd-page" className="mx-auto max-w-3xl px-6 py-16">
      <p>
        This guide moved to <Link href={quickstartPath}>Quickstart</Link>.
      </p>
    </main>
  );
}
