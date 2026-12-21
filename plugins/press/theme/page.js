{
  const all = (selector) => [...document.querySelectorAll(selector)]
  const page = document.querySelector('.page')
  const headings = all('section>h2')
  const links = all('.toc a')
  const notes = all('.note').map((note) => ({ note, ref: document.getElementById(note.id.replace('note', 'ref')) }))
  const wide = matchMedia('screen and (min-width:1240px)')
  document.documentElement.classList.add('js')

  // each note sits level with its number, or below the note before it
  const place = () => {
    let end = 0
    const top = page.getBoundingClientRect().top
    for (const { note, ref } of notes) {
      const hidden = !ref.getClientRects().length
      note.hidden = wide.matches && hidden
      if (!wide.matches || hidden) {
        note.style.top = ''
        continue
      }
      const y = Math.max(ref.getBoundingClientRect().top - top - 4, end)
      note.style.top = `${y}px`
      end = y + note.offsetHeight + 16
    }
  }
  // only a box that really scrolls needs to stop the Tab key
  const boxes = all('[tabindex="0"]')
  const stops = () => {
    for (const box of boxes) box.tabIndex = box.scrollWidth > box.clientWidth ? 0 : -1
  }
  const toc = document.querySelector('.toc')
  let shown = -1
  const follow = () => {
    const atEnd = scrollY > 0 && scrollY + innerHeight >= document.documentElement.scrollHeight - 4
    const current = atEnd ? headings.length - 1 : headings.findLastIndex((h) => h.getBoundingClientRect().top < innerHeight * 0.35)
    links.forEach((link, i) => (i === current ? link.setAttribute('aria-current', 'true') : link.removeAttribute('aria-current')))
    if (current !== shown && current >= 0 && toc.scrollHeight > toc.clientHeight) toc.scrollTop = links[current].offsetTop - toc.clientHeight / 2
    shown = current
  }
  const refresh = () => {
    place()
    stops()
    follow()
  }

  for (const { note, ref } of notes) {
    const mark = (on) => () => [note, ref].forEach((el) => el.classList.toggle('on', on))
    for (const el of [note, ref]) {
      el.addEventListener('mouseenter', mark(true))
      el.addEventListener('focusin', mark(true))
      el.addEventListener('mouseleave', mark(false))
      el.addEventListener('focusout', mark(false))
    }
  }
  for (const button of all('.copy')) {
    const label = button.textContent
    button.addEventListener('click', async () => {
      const lines = [...button.parentElement.querySelectorAll('.same>code,.add>code,pre>code')]
      try {
        await navigator.clipboard.writeText(lines.map((line) => line.textContent).join('\n'))
        button.textContent = button.dataset.done
      } catch {
        button.textContent = button.dataset.failed
      }
      setTimeout(() => (button.textContent = label), 1600)
    })
  }
  for (const details of all('details')) details.addEventListener('toggle', refresh)

  let closed = []
  addEventListener('beforeprint', () => {
    closed = all('details:not([open])')
    for (const details of closed) details.open = true
    for (const { note } of notes) note.hidden = false
  })
  addEventListener('afterprint', () => {
    for (const details of closed) details.open = false
    refresh()
  })
  addEventListener('scroll', () => requestAnimationFrame(follow), { passive: true })
  addEventListener('resize', refresh)
  document.fonts.ready.then(refresh)
  refresh()
}
