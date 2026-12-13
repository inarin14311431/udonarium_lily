// ag-psd の一部(デバッグ出力)が Node の util を require するので、ブラウザ用の空の代わりを置く
export function inspect(value: any): string {
  try { return JSON.stringify(value); } catch (e) { return String(value); }
}
