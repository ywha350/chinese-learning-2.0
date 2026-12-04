const database = new Promise((resolve, reject) => {
  const request = indexedDB.open('chinese-conversation', 1)
  request.onupgradeneeded = () => {
    const db = request.result
    db.createObjectStore('sentences', { keyPath: 'id' })
    db.createObjectStore('settings')
    db.createObjectStore('results', { keyPath: 'id', autoIncrement: true })
  }
  request.onsuccess = () => resolve(request.result)
  request.onerror = () => reject(request.error)
})

export async function transact(name, mode, operation) {
  const db = await database
  return new Promise((resolve, reject) => {
    const tx = db.transaction(name, mode)
    const request = operation(tx.objectStore(name))
    tx.oncomplete = () => resolve(request.result)
    tx.onabort = () => reject(tx.error)
  })
}

// Serialize changes across tabs and commit the session and recall history together.
export async function updateProgress(change, initialize) {
  const db = await database
  return new Promise((resolve,reject) => {
    const tx = db.transaction(['settings','results'],'readwrite')
    const store = tx.objectStore('settings')
    const read = store.get('study-progress-v1')
    let state
    function apply() {
      const wasFinished = state.session?.finished
      change(state)
      if (!wasFinished && state.session?.finished) {
        const q=state.session
        tx.objectStore('results').add({ date:Date.now(),
          answers:q.questions.map((item,i)=>({...item,correct:q.answers[i],
            rating:q.ratings?.[i],answeredAt:q.answeredAt?.[i]})) })
      }
      store.put(state,'study-progress-v1')
    }
    read.onsuccess = () => {
      state=read.result
      if (state) return apply()
      const old=tx.objectStore('results').getAll()
      old.onsuccess=()=>{ state=initialize(old.result); apply() }
    }
    tx.oncomplete=()=>resolve(state)
    tx.onabort=()=>reject(tx.error)
  })
}
