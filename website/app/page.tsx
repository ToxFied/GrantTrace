import type { Metadata } from "next";
import Link from "next/link";
import { Playground } from "@/components/playground";
import { RealProjects } from "@/components/real-projects";
import { deploymentBasePath, productionUrl, repositoryUrl } from "@/lib/shared";

export const metadata: Metadata = {
  title: "GrantTrace: the GitHub App permissions your code really uses",
  alternates: { canonical: `${productionUrl}/` },
};

export default function Page() {
  return (
    <div className="min-h-screen bg-black text-white [color-scheme:dark]">
      <header className="mx-auto flex max-w-[88rem] items-center gap-6 px-4 py-4 text-sm sm:px-8">
        <span className="me-auto flex items-center gap-2.5 font-medium">
          <img
            src={`${deploymentBasePath}/granttrace-mark.svg`}
            width="22"
            height="22"
            alt=""
          />
          GrantTrace
        </span>
        <Link href="/docs/" className="underline-offset-4 hover:underline">
          Docs
        </Link>
        <a href={repositoryUrl} className="underline-offset-4 hover:underline">
          GitHub
        </a>
      </header>
      <main id="nd-page" className="mx-auto max-w-[88rem] px-4 pb-24 sm:px-8">
        <h1 className="max-w-[22ch] pt-10 pb-8 text-4xl font-medium tracking-[-0.035em] text-balance sm:pt-14 sm:text-6xl">
          Which permissions does your GitHub App actually use?
        </h1>
        <Playground />
        <section className="grid gap-x-12 gap-y-6 pt-20 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          <div>
            <h2 className="text-2xl font-medium tracking-[-0.02em]">
              The CLI records the requests your tests send
            </h2>
            <p className="max-w-[52ch] pt-3 leading-relaxed">
              The box above only reads names in source text. The CLI runs your
              real test command, watches fetch, Octokit, axios and node:http,
              and keeps the result in a lockfile. CI fails when a change needs
              access nobody reviewed.
            </p>
          </div>
          <pre className="overflow-x-auto border-t border-white/20 pt-4 font-mono text-[0.8125rem] leading-6 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-8">
            <code>{`$ granttrace record suite -- npm test
$ granttrace audit app.yml

Granted permissions
`}</code>
            <code className="text-[#ffd33d]">{`  ~ issues: write -> read  more than needed
`}</code>
            <code>{`      event: issue_comment
    contents: write
      POST /repos/{owner}/{repo}/git/refs
      PUT /repos/{owner}/{repo}/contents/{path}`}</code>
          </pre>
        </section>
        <RealProjects />
      </main>
    </div>
  );
}
