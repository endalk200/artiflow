import type { Source } from "@artiflow/contract"
import { Effect, Path } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"

/** Keeps only the path of a remote. Its host, user name and any password in it are left out. */
export const repositoryFromRemote = (remote: string): string | undefined => {
  const match = /^(?:[a-z+]+:\/\/[^/]+\/|[^/:]+:)(.+?)(?:\.git)?\/?$/i.exec(remote.trim())
  return match?.[1]?.replace(/^\/+/, "") || undefined
}

const limit = (text: string) => text.slice(0, 300)

/** Records where an artifact was published from. Outside a repository, only the folder name is known. */
export const detectSource = Effect.gen(function* () {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
  const path = yield* Path.Path
  const git = (...args: ReadonlyArray<string>) =>
    spawner.string(ChildProcess.make("git", args, { stderr: "ignore" })).pipe(
      Effect.map((output) => output.trim()),
      Effect.orElseSucceed(() => ""),
    )
  const [remote, branch] = yield* Effect.all([git("remote", "get-url", "origin"), git("branch", "--show-current")], {
    concurrency: 2,
  })
  const repository = repositoryFromRemote(remote)
  const directory = path.basename(process.cwd())
  return {
    ...(repository === undefined ? {} : { repository: limit(repository) }),
    ...(branch === "" ? {} : { branch: limit(branch) }),
    ...(directory === "" ? {} : { directory: limit(directory) }),
  } satisfies Source
})
