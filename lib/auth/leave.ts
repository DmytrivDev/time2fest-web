/** Повний перехід на адресу документа (окремо, щоб тести могли підмінити: `window.location` у jsdom незмінний). */
export function leaveTo(path: string): void {
  window.location.assign(path);
}
