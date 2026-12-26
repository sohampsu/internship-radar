/*
 * What the save button does on the page it's pressed on: read it, then open the app with what
 * it found. button.ts turns this file into a bookmark, so it can't import anything.
 */
;(function () {
  var page = { u: location.href, t: document.title }

  // On these sites it takes what an ordinary bookmark does, and nothing more.
  var bookmarkOnly = /(^|\.)(linkedin|joinhandshake|indeed|glassdoor|ziprecruiter)\.[a-z.]+$/
  if (!bookmarkOnly.test(location.hostname)) {
    // Most hiring sites describe the job in their page for search engines to read.
    var job
    var look = function (item) {
      if (job || !item || typeof item !== 'object') return
      if (/JobPosting/.test(item['@type'])) job = item
      else for (var key in item) look(item[key])
    }
    document.querySelectorAll('script[type="application/ld+json"]').forEach(function (script) {
      try {
        look(JSON.parse(script.textContent))
      } catch {
        // Some pages get it wrong. The title still says what the job is.
      }
    })
    if (job) {
      var place = [].concat(job.jobLocation || [])[0] || {}
      var address = place.address || {}
      page.r = job.title
      page.c = (job.hiringOrganization || {}).name || job.hiringOrganization
      page.p = address.addressLocality
        ? address.addressLocality + ', ' + (address.addressRegion || '')
        : job.jobLocationType && 'Remote'
    }
    page.n = String(getSelection())
  }

  var link = '__APP__#save?'
  for (var name in page)
    if (typeof page[name] === 'string' && page[name])
      link += name + '=' + encodeURIComponent(page[name].slice(0, 1500)) + '&'
  // A second press uses the same tab. If the browser won't open one, this one goes there.
  if (!window.open(link, 'internship-radar')) location.href = link
})()
