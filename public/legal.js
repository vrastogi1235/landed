fetch('/api/status').then((r) => r.json()).then((s) => {
  if (s.contact) document.querySelectorAll('#contactLine').forEach((el) => { el.textContent = 'Contact: '; const a = document.createElement('a'); a.href = 'mailto:' + s.contact; a.textContent = s.contact; el.append(a); });
}).catch(() => {});
