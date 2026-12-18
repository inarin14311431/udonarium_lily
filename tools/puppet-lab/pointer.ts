// 重ね描きの canvas が、マウスの操作を受け取るか。補正の制御点の編集・目印・骨の節のどれかを動かせるときだけ受け取る
// (受け取ると、絵の上のマウス追従は止まる)
export function updateOverlayPointer() {
  let checked = (id: string) => !!(document.getElementById(id) as HTMLInputElement)?.checked;
  let bone = document.body.classList.contains('boneedit') && !!document.querySelector('.pane.on[data-pane="layer"]');
  let overlay = document.getElementById('overlay');
  if (overlay) overlay.style.pointerEvents = checked('editkeys') || checked('markson') || bone ? 'auto' : 'none';
}
