import { useState } from 'react'
import { Icon } from '../design/Icon'
import { say } from '../design/Toast'
import { saveButton } from './button'

/** How to put the save button in a browser, by dragging it or, on a phone, by copying it. */
export function SaveButtonSetup() {
  const [code] = useState(() => saveButton())
  const [showCode, setShowCode] = useState(false)
  // Inside another page, such as a preview, no other site can open this one.
  const preview = window.self !== window.top

  const copy = () =>
    navigator.clipboard.writeText(code).then(
      () => say('Code copied'),
      () => setShowCode(true),
    )

  const computer = (
    <section key="computer">
      <h3>On a computer</h3>
      <p>
        Drag this button to your bookmarks bar. If the bar is hidden, press Ctrl+Shift+B, or
        ⌘+Shift+B on a Mac.
      </p>
      <a
        className="btn save-button"
        // Set by hand, since React won't write an address that runs code.
        ref={(link) => link?.setAttribute('href', code)}
        onClick={(event) => {
          event.preventDefault()
          say('Drag it to your bookmarks bar, then press it on a job’s page')
        }}
      >
        <Icon name="bookmark" size={18} /> Save to Radar
      </a>
    </section>
  )
  const phone = (
    <section key="phone">
      <h3>On a phone or tablet</h3>
      <ol>
        <li>
          <button type="button" className="link" onClick={copy}>
            Copy the code
          </button>
          {showCode && (
            <textarea className="field" aria-label="Code" rows={3} readOnly value={code} />
          )}
        </li>
        <li>Bookmark any page, then edit that bookmark. Paste the code in place of its address.</li>
        <li>
          On a job's page, choose it from your bookmarks. In Chrome on Android, type its name in the
          address bar and choose it there.
        </li>
      </ol>
    </section>
  )
  const touch = matchMedia('(hover: none)').matches

  return (
    <div className="save-setup">
      <p>
        Add a button to your browser that saves the job you're looking at. The job opens here with
        the company, role and place filled in, for you to check before it's added.
      </p>
      {preview && (
        <p className="notice">
          This is a preview, which other sites can't open. The button will work once the site is
          online.
        </p>
      )}
      {touch ? [phone, computer] : [computer, phone]}
      <p>If nothing happens on some site, copy the job's link into Add application instead.</p>
      <section>
        <h3>What it reads</h3>
        <p className="note">
          Only the page you press it on: the address, the title, the job details the page gives
          search engines, and any text you've selected. On LinkedIn, Handshake, Indeed, Glassdoor
          and ZipRecruiter it takes the address and title alone. All of it goes straight to this app
          in your browser.
        </p>
      </section>
    </div>
  )
}
