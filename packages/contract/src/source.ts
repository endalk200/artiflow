/** Keeps only the path of a remote. Its host, user name and any password in it are left out. */
export const repositoryFromRemote = (remote: string): string | undefined => {
  const match = /^(?:[a-z+]+:\/\/[^/]+\/|[^/:]+:)(.+?)(?:\.git)?\/?$/i.exec(remote.trim())
  return match?.[1]?.replace(/^\/+/, "") || undefined
}
