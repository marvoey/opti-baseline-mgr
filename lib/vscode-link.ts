/**
 * VS Code opens a folder from a link. Under WSL it has to go through the remote extension.
 * `windowId=_blank` makes VS Code open the folder in a new window instead of reusing an open one.
 */
export function vscodeLink(folder: string): string {
  const distro = process.env.WSL_DISTRO_NAME;
  // Windows paths look like C:/Users/..., so they need a slash after the host: vscode://file/C:/Users/...
  const posixLike = (folder.startsWith("/") ? folder : `/${folder}`).replace(/\\/g, "/");
  const base = distro ? `vscode://vscode-remote/wsl+${encodeURIComponent(distro)}${encodeURI(posixLike)}` : `vscode://file${encodeURI(posixLike)}`;
  return `${base}?windowId=_blank`;
}
