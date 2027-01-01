import type { BaseLayoutProps } from "fumadocs-ui/layouts/shared";
import {
  appName,
  deploymentBasePath,
  repositoryUrl,
} from "./shared";

function Brand() {
  return (
    <span className="flex items-center gap-2.5">
      <img
        aria-hidden="true"
        src={`${deploymentBasePath}/granttrace-mark.svg`}
        className="size-6"
        width="24"
        height="24"
        alt=""
      />
      <span className="tracking-[-0.02em]">{appName}</span>
    </span>
  );
}

export function baseOptions(): BaseLayoutProps {
  return {
    nav: {
      title: <Brand />,
      url: "/",
    },
    githubUrl: repositoryUrl,
  };
}
