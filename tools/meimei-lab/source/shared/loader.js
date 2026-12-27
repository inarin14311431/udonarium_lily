// 配信先はビルド時に確定した同一オリジンのファイルだけ。通信エラー後は再試行できる。
const loadLabScript = (() => {
  const loading = new Map()
  return name => {
    if (loading.has(name)) return loading.get(name)
    const src = labScripts[name]
    const promise = new Promise((resolve,reject) => {
      const script = document.createElement('script')
      script.src = src
      script.onload = resolve
      script.onerror = () => {
        script.remove()
        loading.delete(name)
        reject(new Error('データを読み込めませんでした。通信を確認して、もう一度お試しください。'))
      }
      document.head.appendChild(script)
    })
    loading.set(name,promise)
    return promise
  }
})()
