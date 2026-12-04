import './style.css'
import course from './course.json'
import { freshProgress, newCard, migrateCards, recordReview, examPool, makeExam } from './repetition.js'
import { transact, updateProgress } from './storage.js'
import backIcon from 'lucide-static/icons/chevron-left.svg?raw'
import nextIcon from 'lucide-static/icons/chevron-right.svg?raw'
import volume from 'lucide-static/icons/volume-2.svg?raw'
import stopIcon from 'lucide-static/icons/square.svg?raw'
import playIcon from 'lucide-static/icons/play.svg?raw'

const app = document.querySelector('#app')
const lessons = new Map(course.map(lesson=>[lesson.day,lesson]))
let lesson = course[0]
const rates = [0.5, 0.75, 1, 1.25, 1.5]
let sentences = [], speed = 1, page = 'learn', quiz, playing = null, playback = 0, all = false
let progress = freshProgress(), shown = false, busy = false, wakeTimer
const linesById = new Map(course.flatMap(day=>day.lines.map(line=>[line.id,line])))
function initialize(history) {
  const state = freshProgress()
  for (const result of history.sort((a,b)=>a.date-b.date)) {
    for (const item of result.answers ?? []) {
      if (linesById.has(item.id) && typeof item.correct==='boolean') {
        state.cards[item.id]=recordReview(state.cards[item.id],item.rating ?? (item.correct?'good':'again'),item.answeredAt ?? result.date)
      }
    }
  }
  return state
}
const sync = async change => {
  progress=await updateProgress(state=>{ migrateCards(state); change(state) },initialize)
  quiz=progress.session
}
let error = ''
const revealed = new Set()
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const btn = (action, label, cls = '', attrs = '') => '<button type="button" data-action="'+action+'" class="'+cls+'" '+attrs+'>'+label+'</button>'
const iconButton = (action, icon, label, cls='') => btn(action, icon, 'icon '+cls, 'aria-label="'+label+'"')
const speedBar = () => '<div class="speed" role="group" aria-label="재생 속도">'+rates.map(r => btn('rate-'+r, (r===1?'1.0':r)+'×', '', 'aria-pressed="'+(r===speed)+'"')).join('')+'</div>'
const primary = (action,label,disabled=false) => btn(action,label,'primary',disabled?'disabled':'')
const words = s => '<span class="zh" lang="zh-CN">'+esc(s.zh)+'</span><span class="pinyin" lang="zh-Latn">'+esc(s.pinyin)+'</span><span class="meaning">'+esc(s.ko)+'</span>'
const countCorrect = () => quiz.answers.filter(Boolean).length
const indices = () => sentences.map((_,i)=>i).filter(i=>page!=='review'||!quiz.answers[i])
const audioButton = (i,cls='') => iconButton('audio-'+i, playing===i?stopIcon:volume, playing===i?'정지':(i+1)+'번 문장 듣기', cls)

function navigate(next, replace=false, day=lesson.day) {
  history[replace?'replaceState':'pushState'](null,'','#'+next+'/'+day)
  enter(next,day)
}
function enter(next,day=lesson.day) {
  halt()
  error=''
  lesson=lessons.get(Number(day))??lesson
  page=['topics','learn','exam','question','result','review'].includes(next)?next:'topics'
  if (['question','result','review'].includes(page)) {
    if (!quiz) page='exam'
    else if (!quiz.finished) page='question'
    else if (page==='question') page='result'
  }
  sentences=['question','result','review'].includes(page)?quiz.questions.map(q=>linesById.get(q.id)):lesson.lines
  shown=false
  revealed.clear()
  render()
  app.querySelector('h1')?.focus()
}
function openLocation() {
  const [page,day]=location.hash.slice(1).split('/')
  enter(page,day)
}
const player = new Audio()
function halt() {
  playback++
  player.onended=null
  player.onerror=null
  player.pause()
  if (player.hasAttribute('src')) {
    player.removeAttribute('src')
    player.load()
  }
  playing=null
  all=false
}
function alertUser(message) {
  error=message
  app.querySelector('[role=alert]').textContent=message
}
function refreshAudio() {
  for (const button of app.querySelectorAll('[data-action^="audio-"]')) {
    const i=Number(button.dataset.action.slice(6))
    button.innerHTML=playing===i?stopIcon:volume
    button.setAttribute('aria-label', playing===i?'정지':(i+1)+'번 문장 듣기')
    button.closest('.row')?.classList.toggle('playing',playing===i)
  }
  const button=app.querySelector('[data-action="all"]')
  if (button) button.innerHTML=all?stopIcon+'전체 정지':playIcon+'전체 듣기'
}
function play(list, sequence=false) {
  halt()
  alertUser('')
  const token=playback
  all=sequence
  function advance(pos) {
    if (token!==playback) return
    playing=list[pos]??null
    if (playing===null) all=false
    refreshAudio()
    if (playing===null) return
    player.src='/api/tts/'+encodeURIComponent(sentences[playing].id)
    player.defaultPlaybackRate=speed
    player.playbackRate=speed
    player.onended=()=>advance(pos+1)
    const failed=()=>{
      if (token!==playback) return
      halt()
      refreshAudio()
      alertUser('Qwen 음성을 재생할 수 없습니다. 서버 API 키와 연결을 확인해 주세요.')
    }
    player.onerror=failed
    player.play().catch(failed)
  }
  advance(0)
}
function render() {
  let title=lesson.day+'일차 · '+lesson.topic, content='', footer='', tabs=''
  clearTimeout(wakeTimer)
  if (page==='topics'||page==='exam') {
    title='중국어 회화'
    tabs='<nav aria-label="모드">'+['topics','exam'].map((p,i)=>btn(p,['학습','시험'][i],'',p===page?'aria-current="page"':'')).join('')+'</nav>'
  }
  if (page==='learn'||page==='review') {
    if (page==='review') title='오답 복습'
    const rows=indices()
    content=rows.map(i=>{
      const s=sentences[i], open=revealed.has(i)
      const text=open?words(s):'<span class="blind"></span>'
      return '<div class="row'+(playing===i?' playing':'')+'"><span class="speaker">'+esc(s.speaker)+'</span>'+btn('reveal-'+i,text,'reveal','aria-expanded="'+open+'" '+(open?'':'aria-label="'+(i+1)+'번 문장 공개"'))+audioButton(i)+'</div>'
    }).join('')
    footer=speedBar()+primary('all',all?stopIcon+'전체 정지':playIcon+'전체 듣기',!rows.length)
    if (page==='learn') footer+=btn('exam','시험으로 이동','secondary')
  } else if (page==='topics') {
    content=course.map(item=>{
      return btn('day-'+item.day,item.day+'일차 · '+esc(item.topic)+nextIcon,'choice')
    }).join('')
  } else if (page==='exam') {
    const now=Date.now(), pool=examPool(course,progress,now)
    const resume=quiz && !quiz.finished
    if (!resume && !pool.due.length) {
      if (Number.isFinite(pool.nextDue)) {
        content='다음 복습 · '+new Date(pool.nextDue).toLocaleString('ko-KR',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})
        wakeTimer=setTimeout(()=>{if(page==='exam') render()},Math.min(2147483647,Math.max(1,pool.nextDue-now)))
      } else content='학습에서 문장을 먼저 열어 주세요.'
    }
    if (!resume && pool.due.length) content='복습할 문장 · '+pool.due.length+'개'
    footer=primary('start',resume?'시험 이어가기':'시험 시작',!resume&&!pool.due.length)
  } else if (page==='question') {
    const i=quiz.index,s=sentences[i]
    title='중국어 문장 떠올리기'
    const alreadyGraded=typeof quiz.answers[i]==='boolean'
    if (shown || alreadyGraded) {
      content='<div class="answer"><div>'+words(s)+'</div>'+audioButton(i)+'</div>'
      footer=alreadyGraded?primary('next','다음'):'<div class="actions">'+
        [['again','Again · 잊었어요'],['hard','Hard · 어려웠어요'],['good','Good · 기억했어요'],['easy','Easy · 쉬웠어요']]
          .map(([action,label])=>btn(action,label,'secondary')).join('')+'</div>'
    } else {
      content='<p class="prompt">'+esc(s.ko)+'</p>'
      footer=primary('show','정답 확인')
    }
  } else {
    title='시험 결과'
    const correct=countCorrect(), wrong=sentences.length-correct
    content='<dl>'+[['점수',Math.round(100*correct/sentences.length)+'점'],['정답',correct+'개'],['오답',wrong+'개']].map(([k,v])=>'<div><dt>'+k+'</dt><dd>'+v+'</dd></div>').join('')+'</dl>'
    const canRetry=examPool(course,progress,Date.now()).due.length>0
    footer=btn('review','오답 복습',wrong?'primary':'secondary',wrong?'':'disabled')+btn('start','다시 시험','secondary',canRetry?'':'disabled')+btn('topics','학습으로 돌아가기',wrong?'secondary':'primary')
  }
  app.innerHTML='<header>'+(['topics','exam'].includes(page)?'':iconButton('back',backIcon,'뒤로가기'))+'<h1 tabindex="-1">'+title+'</h1>'+(page==='question'?'<span class="progress">'+(quiz.index+1)+' / '+sentences.length+'</span>':'')+'</header>'+tabs+'<section class="'+(page==='question'?'question':'')+'">'+content+'</section><p role="alert">'+esc(error)+'</p>'+(footer?'<footer>'+footer+'</footer>':'')
}
async function begin() {
  await sync(state=>{
    if (!state.session || state.session.finished) {
      const now=Date.now()
      state.session=makeExam(examPool(course,state,now))
    }
  })
  navigate(quiz?'question':'exam')
}
async function answer(rating) {
  const answeredAt=Date.now()
  halt()
  const token=quiz.token, index=quiz.index
  await sync(state=>{
    const q=state.session
    if (!q || q.finished || q.token!==token || q.index!==index) return
    if (typeof q.answers[index]!=='boolean') {
      if (!rating) return
      q.answers[index]=rating!=='again'
      q.ratings ??= []
      q.answeredAt ??= []
      q.ratings[index]=rating
      q.answeredAt[index]=answeredAt
      const id=q.questions[index].id
      state.cards[id]=recordReview(state.cards[id],rating,answeredAt)
    }
    if (index+1===q.questions.length) q.finished=true
    else q.index++
  })
  enter(quiz?.finished?'result':'question')
  if (page==='result') history.replaceState(null,'','#result')
}
async function handleClick(event) {
  const b=event.target.closest('button')
  if (!b) return
  const action=b.dataset.action
  if (action.startsWith('day-')) {
    const day=Number(action.slice(4))
    navigate('learn',false,day)
    return
  }
  if (action==='back') return navigate(({learn:'topics',exam:'topics',question:'exam',result:'exam',review:'result'})[page],true)
  if (['topics','exam','review'].includes(action)) return navigate(action)
  if (action==='start') return begin()
  if (action.startsWith('rate-')) {
    speed=Number(action.slice(5))
    app.querySelectorAll('.speed button').forEach(el=>el.setAttribute('aria-pressed',el===b))
    transact('settings','readwrite',s=>s.put(speed,'speed')).catch(()=>alertUser('배속을 저장할 수 없습니다.'))
    if (playing!==null) player.playbackRate=speed
    return
  }
  if (action.startsWith('reveal-')) {
    const i=Number(action.slice(7)), open=!revealed.has(i)
    if (open && page==='learn' && !progress.seen[sentences[i].id]) {
      const id=sentences[i].id
      const openedAt=Date.now()
      await sync(state=>{
        state.seen[id]=true
        state.cards[id] ??= newCard(openedAt)
      })
    }
    if (open) revealed.add(i)
    else revealed.delete(i)
    b.innerHTML=open?words(sentences[i]):'<span class="blind"></span>'
    b.setAttribute('aria-expanded',open)
    if (open) b.removeAttribute('aria-label')
    else b.setAttribute('aria-label',(i+1)+'번 문장 공개')
    return
  }
  if (action==='all'||action.startsWith('audio-')) {
    const i=Number(action.slice(6))
    if (action==='all'?all:playing===i) { halt(); refreshAudio() }
    else if (action==='all') play(indices(),true)
    else play([i])
    return
  }
  if (action==='show') {
    halt()
    shown=true
    render()
    app.querySelector('footer button').focus()
  } else if (['again','hard','good','easy','next'].includes(action)) {
    return answer(action==='next'?null:action)
  }
}
app.addEventListener('click',async event=>{
  if (busy) return
  busy=true
  try { await handleClick(event) }
  catch { alertUser('진행 상황을 저장할 수 없습니다. 다시 시도해 주세요.') }
  finally { busy=false }
})
window.addEventListener('hashchange',openLocation)
try {
  const [stored]=await Promise.all([
    transact('settings','readonly',s=>s.get('speed')),
    sync(()=>{})
  ])
  if (rates.includes(stored)) speed=stored
  openLocation()
} catch {
  render()
  alertUser('기기의 학습 저장소를 열 수 없습니다.')
}
