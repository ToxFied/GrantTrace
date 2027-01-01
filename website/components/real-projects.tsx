import results from "../../case-studies/results.json";
import { repositoryUrl } from "@/lib/shared";

type Unaccounted = (typeof results)[number]["unaccounted"][number];

function unaccountedLabel({ finding, template }: Unaccounted): string {
  return finding === "graphql" ? "GraphQL" : (template ?? "undocumented paths");
}

export function RealProjects() {
  return (
    <section className="pt-20">
      <h2 className="text-2xl font-medium tracking-[-0.02em]">
        Recorded from real test suites, with no code changes
      </h2>
      <div className="overflow-x-auto pt-5">
        <table className="w-full min-w-[46rem] border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-white/30 align-bottom">
              {["Project", "Requests", "Routes", "Permissions used", "Not accounted for"].map(
                (heading) => (
                  <th key={heading} className="py-2 pe-6 font-medium">
                    {heading}
                  </th>
                ),
              )}
            </tr>
          </thead>
          <tbody className="font-mono text-[0.8125rem]">
            {results.map((project) => (
              <tr
                key={project.name}
                className="border-b border-white/15 align-top"
              >
                <td className="py-2.5 pe-6 whitespace-nowrap">
                  <a
                    href={`https://github.com/${project.name}/tree/${project.commit}`}
                    className="underline-offset-4 hover:underline"
                  >
                    {project.name}
                  </a>
                </td>
                <td className="py-2.5 pe-6 tabular-nums">{project.requests.toLocaleString("en-US")}</td>
                <td className="py-2.5 pe-6 tabular-nums">
                  {project.routes.length}
                </td>
                <td className="py-2.5 pe-6">
                  {Object.entries(project.permissions)
                    .map(([permission, level]) => `${permission}: ${level}`)
                    .join(", ")}
                </td>
                <td className="py-2.5">
                  {[...new Set(project.unaccounted.map(unaccountedLabel))].join(", ") ||
                    "none"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="pt-4 text-sm">
        <a
          href={`${repositoryUrl}/tree/main/case-studies`}
          className="underline underline-offset-4"
        >
          Commits, commands and how to reproduce this
        </a>
      </p>
    </section>
  );
}
