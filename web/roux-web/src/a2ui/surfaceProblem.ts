// What is wrong with a surface, as data: each problem a check finds, collected so a surface reports them all at
// once (a designer fixing one at a time pays a round trip each), then refused together.

/**
 * One thing wrong with a surface. `code` names the kind of problem and never changes for it (a tool counts them);
 * `component`, `prop` and `path` say where, when there is one; `message` names the cause and the fix.
 */
export type SurfaceProblem = {
  code: string;
  message: string;
  component?: string;
  prop?: string;
  path?: string;
};

/** A surface refused, with every problem found in it; its message says so, then each problem's message on its line. */
export class SurfaceRefusal extends Error {
  constructor(
    readonly surface: string,
    readonly problems: readonly SurfaceProblem[],
  ) {
    super([`${surface} is not a surface roux can type:`, ...problems.map((problem) => problem.message)].join("\n"));
    this.name = "SurfaceRefusal";
  }
}
