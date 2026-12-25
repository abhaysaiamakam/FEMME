'use client';
import { Fragment } from 'react';

import { ThemeButton } from './parts.jsx';

// The approved screens, ported from the design canvas.
export default function FlowView({ v }) {
  return (
    <>
      <div style={{ position: "relative", width: "390px", height: "844px", overflow: "hidden", background: "var(--o-back)", color: v.ink, fontFamily: "'Anek Latin', 'Segoe UI', system-ui, sans-serif", transition: "color 1.6s", userSelect: "none", WebkitUserSelect: "none" }}>
        <canvas className={"wake"} ref={v.canvasRef} aria-hidden={"true"} onPointerDown={v.down} onPointerMove={v.move} onPointerUp={v.up} onPointerCancel={v.up} style={{ position: "absolute", inset: "0", width: "390px", height: "844px", touchAction: "none", display: "block" }} />
        <div style={{ position: "absolute", left: "24px", right: "12px", top: "52px", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <span style={{ display: "flex", alignItems: "center", minHeight: "44px" }}>
            {v.canBack ? (<>
              <button type={"button"} aria-label={"Back"} onClick={v.back} style={{ width: "44px", height: "44px", marginLeft: "-14px", padding: "0", border: "0", background: "transparent", color: "inherit", cursor: "pointer", display: "grid", placeItems: "center" }}>
                <svg aria-hidden={"true"} width={"24"} height={"24"} viewBox={"0 0 24 24"} fill={"none"} stroke={"currentColor"} strokeWidth={"2.2"} strokeLinecap={"round"} strokeLinejoin={"round"}>
                  <path d={"M15 5l-7 7 7 7"} />
                </svg>
              </button>
            </>) : null}
            {v.hasPips ? (<>
              <span role={"img"} aria-label={v.pipName} style={{ display: "flex", gap: "6px", marginLeft: "6px" }}>
                {(v.pips || []).map((d, d_i) => (<Fragment key={d_i}>
                  <span style={{ width: d.w, height: "6px", borderRadius: "3px", background: d.c, transition: "width .5s, background .5s" }} />
                </Fragment>))}
              </span>
            </>) : null}
            {v.noPips ? (<>
              <span style={{ fontSize: "21px", fontWeight: "600", letterSpacing: ".02em" }}>
                {"FEMME"}
              </span>
            </>) : null}
          </span>
          <span style={{ display: "flex", gap: "2px" }}>
            <button type={"button"} onClick={v.toggleSound} aria-pressed={v.soundOn} style={{ display: v.soundShow, minHeight: "44px", padding: "0 12px", border: "0", background: "transparent", color: "inherit", fontSize: "16px", cursor: "pointer" }}>
              {v.soundLabel}
            </button>
            <button type={"button"} onClick={v.skip} style={{ minHeight: "44px", padding: "0 12px", border: "0", background: "transparent", color: "inherit", fontSize: "16px", fontWeight: "500", cursor: "pointer", display: v.skipShow }}>
              {v.skipLabel}
            </button>
            <ThemeButton />
          </span>
        </div>
        {v.b2 ? (<>
          <div ref={v.labelsRef} style={{ position: "absolute", inset: "0", pointerEvents: "none" }}>
            {(v.signals || []).map((s, s_i) => (<Fragment key={s_i}>
              <button type={"button"} onClick={s.pick} aria-pressed={s.on} style={{ position: "absolute", left: "0", top: "0", height: s.h, padding: s.pad, border: "0", borderRadius: "19px", background: s.bg, color: s.fg, fontSize: s.size, fontWeight: "500", whiteSpace: "nowrap", pointerEvents: "auto", cursor: "pointer", transition: "background .5s, color .5s" }}>
                {s.name}
              </button>
            </Fragment>))}
          </div>
        </>) : null}
        {v.isForm ? (<>
          <form className={"dark"} noValidate onSubmit={v.submit} ref={v.formRef} style={{ position: "absolute", left: "24px", right: "24px", top: "256px", bottom: "34px", margin: "0", display: "flex", flexDirection: "column", color: "var(--o-ink)" }}>
            <h1 ref={v.titleRef} tabIndex={-1} style={{ margin: "0 0 14px", fontSize: "34px", lineHeight: "1.1", fontWeight: "500" }}>
              {v.title}
            </h1>
            {v.hasBody ? (<>
              <p style={{ margin: "-6px 0 16px", fontSize: "17px", lineHeight: "1.4", color: "var(--o-soft)" }}>
                {v.body}
              </p>
            </>) : null}
            {v.hasEmail ? (<>
              <div style={{ marginBottom: "12px" }}>
                <label htmlFor={"acct-email"} style={{ display: "block", marginBottom: "4px", fontSize: "16px", lineHeight: "20px", fontWeight: "500" }}>
                  {"Email"}
                </label>
                <input id={"acct-email"} className={"field"} type={"email"} inputMode={"email"} autoComplete={"email"} autoCapitalize={"none"} spellCheck={"false"} maxLength={254} value={v.email} aria-invalid={v.emailBad} aria-describedby={"acct-error"} onChange={v.setEmail} />
              </div>
            </>) : null}
            {v.hasPw ? (<>
              <div>
                <label htmlFor={"acct-password"} style={{ display: "block", marginBottom: "4px", fontSize: "16px", lineHeight: "20px", fontWeight: "500" }}>
                  {v.pwLabel}
                </label>
                <div style={{ position: "relative" }}>
                  <input id={"acct-password"} className={"field"} type={v.pwType} autoComplete={v.pwAuto} autoCapitalize={"none"} spellCheck={"false"} maxLength={128} value={v.pw} aria-invalid={v.pwBad} aria-describedby={"acct-hint acct-error"} onChange={v.setPw} style={{ paddingRight: "76px" }} />
                  <button type={"button"} onClick={v.toggleShow} aria-pressed={v.show} aria-label={v.showName} style={{ position: "absolute", right: "4px", top: "4px", minWidth: "60px", height: "44px", border: "0", borderRadius: "12px", background: "transparent", color: "var(--o-strong)", fontSize: "16px", fontWeight: "600", cursor: "pointer" }}>
                    {v.showLabel}
                  </button>
                </div>
              </div>
            </>) : null}
            {v.hasCode ? (<>
              <div>
                <label htmlFor={"acct-code"} style={{ display: "block", marginBottom: "4px", fontSize: "16px", lineHeight: "20px", fontWeight: "500" }}>
                  {v.codeLabel}
                </label>
                <input id={"acct-code"} className={"field"} type={"text"} inputMode={v.codeMode} autoComplete={"one-time-code"} autoCapitalize={"none"} spellCheck={"false"} maxLength={v.codeMax} value={v.code} aria-invalid={v.codeBad} aria-describedby={"acct-error"} onChange={v.setCode} style={{ height: "64px", textAlign: "center", fontSize: "30px", letterSpacing: v.codeGap, fontVariantNumeric: "tabular-nums" }} />
              </div>
            </>) : null}
            <p id={"acct-error"} role={"alert"} style={{ margin: "8px 0 0", fontSize: "16px", lineHeight: "1.35", fontWeight: "500", color: "var(--o-err)" }}>
              {v.err}
            </p>
            {v.hasHint ? (<>
              <p id={"acct-hint"} style={{ margin: "0", fontSize: "16px", lineHeight: "1.4", color: "var(--o-soft)" }}>
                {v.hint}
              </p>
            </>) : null}
            {v.hasForgot ? (<>
              <button type={"button"} onClick={v.toForgot} style={{ alignSelf: "flex-start", minHeight: "44px", marginLeft: "-8px", padding: "0 8px", border: "0", background: "transparent", color: "var(--o-strong)", fontSize: "16px", fontWeight: "600", cursor: "pointer" }}>
                {"Forgot your password?"}
              </button>
            </>) : null}
            <div style={{ flex: "1" }} />
            <button type={"submit"} aria-disabled={v.busy} style={{ minHeight: "58px", border: "0", borderRadius: "29px", background: "var(--o-btn)", color: "var(--o-onbtn)", fontSize: "19px", fontWeight: "600", cursor: "pointer" }}>
              {v.primary}
            </button>
            {v.hasGoogle ? (<>
              <div style={{ display: "flex", alignItems: "center", gap: "12px", margin: "10px 0", fontSize: "16px", lineHeight: "20px", color: "var(--o-soft)" }}>
                <span style={{ flex: "1", height: "1px", background: "var(--o-rule)" }} />
                {"or"}
                <span style={{ flex: "1", height: "1px", background: "var(--o-rule)" }} />
              </div>
              <button type={"button"} onClick={v.google} aria-disabled={v.busy} style={{ minHeight: "56px", border: "1px solid #747775", borderRadius: "28px", background: "#ffffff", color: "#1f1f1f", fontSize: "18px", fontWeight: "500", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: "12px" }}>
                <svg aria-hidden={"true"} width={"20"} height={"20"} viewBox={"0 0 48 48"}>
                  <path fill={"#EA4335"} d={"M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"} />
                  <path fill={"#4285F4"} d={"M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"} />
                  <path fill={"#FBBC05"} d={"M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"} />
                  <path fill={"#34A853"} d={"M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"} />
                </svg>
                {v.googleLabel}
              </button>
            </>) : null}
            <button type={"button"} onClick={v.second} style={{ minHeight: "48px", marginTop: "6px", border: "0", background: "transparent", color: "var(--o-ink)", fontSize: "17px", fontWeight: "500", cursor: "pointer" }}>
              {v.secondLabel}
            </button>
          </form>
        </>) : null}
        {v.isOb ? (<>
          <div className={"ob"} ref={v.obRef} style={{ position: "absolute", left: "24px", right: "24px", top: v.obTop, bottom: "34px", display: "flex", flexDirection: "column", justifyContent: v.obAlign, color: v.ink }}>
            <h1 ref={v.titleRef} tabIndex={-1} style={{ margin: "0 0 8px", textWrap: "balance", fontSize: v.obSize, lineHeight: "1.1", fontWeight: "500" }}>
              {v.title}
            </h1>
            {v.hasBody ? (<>
              <p style={{ margin: "0 0 14px", fontSize: "17px", lineHeight: "1.4", color: v.soft }}>
                {v.body}
              </p>
            </>) : null}
            {v.o_name ? (<>
              <div>
                <label htmlFor={"ob-name"} style={{ display: "block", marginBottom: "4px", fontSize: "16px", lineHeight: "20px", fontWeight: "500" }}>
                  {"Your name, or any name you like"}
                </label>
                <input id={"ob-name"} className={"nfield"} type={"text"} autoComplete={"given-name"} maxLength={100} value={v.nm} onChange={v.setName} />
                <fieldset style={{ margin: "14px 0 0", padding: "0", border: "0" }}>
                  <legend style={{ padding: "0", marginBottom: "4px", fontSize: "16px", lineHeight: "20px", fontWeight: "500" }}>
                    {"Date of birth"}
                  </legend>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1.4fr", gap: "8px" }}>
                    <input className={"nfield"} type={"text"} inputMode={"numeric"} maxLength={2} aria-label={"Day"} placeholder={"Day"} value={v.dd} onChange={v.setDd} />
                    <input className={"nfield"} type={"text"} inputMode={"numeric"} maxLength={2} aria-label={"Month"} placeholder={"Month"} value={v.mm} onChange={v.setMm} />
                    <input className={"nfield"} type={"text"} inputMode={"numeric"} maxLength={4} aria-label={"Year"} placeholder={"Year"} value={v.yy} onChange={v.setYy} />
                  </div>
                </fieldset>
              </div>
            </>) : null}
            {v.o_say ? (<>
              <div>
                <label htmlFor={"ob-say"} style={{ display: "block", marginBottom: "4px", fontSize: "16px", lineHeight: "20px", fontWeight: "500" }}>
                  {"In your own words"}
                </label>
                <textarea id={"ob-say"} className={"nfield"} rows={4} maxLength={600} placeholder={v.sayHint} value={v.heardText} onChange={v.setHeard} style={{ height: "118px", padding: "12px 16px", lineHeight: "1.4", resize: "none", display: "block" }} />
                <p aria-live={"polite"} style={{ margin: "12px 0 8px", fontSize: "17px", lineHeight: "1.4", color: v.soft }}>
                  {v.heardLine}
                </p>
              </div>
            </>) : null}
            {v.hasChips ? (<>
              <div role={"group"} aria-label={v.title} style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                {(v.chips || []).map((c, c_i) => (<Fragment key={c_i}>
                  <button type={"button"} onClick={c.pick} aria-pressed={c.on} style={{ minHeight: "46px", padding: "0 17px", border: "0", borderRadius: "23px", background: c.bg, color: c.fg, fontSize: "17px", fontWeight: "500", cursor: "pointer", transition: "background .3s, color .3s" }}>
                    {c.name}
                  </button>
                </Fragment>))}
              </div>
            </>) : null}
            {v.hasCal ? (<>
              <div>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                  <button type={"button"} onClick={v.prevMonth} aria-label={"Earlier month"} aria-disabled={v.noPrev} style={{ width: "44px", height: "44px", padding: "0", border: "0", background: "transparent", color: "inherit", opacity: v.prevDim, cursor: "pointer" }}>
                    <svg aria-hidden={"true"} width={"22"} height={"22"} viewBox={"0 0 24 24"} fill={"none"} stroke={"currentColor"} strokeWidth={"2.2"} strokeLinecap={"round"} strokeLinejoin={"round"}>
                      <path d={"M15 5l-7 7 7 7"} />
                    </svg>
                  </button>
                  <span aria-live={"polite"} style={{ fontSize: "18px", fontWeight: "600" }}>
                    {v.monthName}
                  </span>
                  <button type={"button"} onClick={v.nextMonth} aria-label={"Later month"} aria-disabled={v.noNext} style={{ width: "44px", height: "44px", padding: "0", border: "0", background: "transparent", color: "inherit", opacity: v.nextDim, cursor: "pointer" }}>
                    <svg aria-hidden={"true"} width={"22"} height={"22"} viewBox={"0 0 24 24"} fill={"none"} stroke={"currentColor"} strokeWidth={"2.2"} strokeLinecap={"round"} strokeLinejoin={"round"}>
                      <path d={"M9 5l7 7-7 7"} />
                    </svg>
                  </button>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", justifyItems: "center" }}>
                  {(v.weekdays || []).map((n, n_i) => (<Fragment key={n_i}>
                    <span aria-hidden={"true"} style={{ height: "22px", fontSize: "14px", lineHeight: "22px", color: v.soft }}>
                      {n.name}
                    </span>
                  </Fragment>))}
                  {(v.days || []).map((d, d_i) => (<Fragment key={d_i}>
                    <button type={"button"} onClick={d.pick} aria-label={d.full} aria-pressed={d.on} aria-disabled={d.off} style={{ visibility: d.show, width: "44px", height: "40px", padding: "0", border: d.ring, borderRadius: "20px", background: d.bg, color: d.fg, fontSize: "17px", fontWeight: "500", fontVariantNumeric: "tabular-nums", cursor: "pointer", position: "relative" }}>
                      {d.n}
                      <span aria-hidden={"true"} style={{ position: "absolute", left: "50%", bottom: "3px", width: "14px", height: "4px", marginLeft: "-7px", borderRadius: "2px", background: d.dot }} />
                    </button>
                  </Fragment>))}
                </div>
              </div>
            </>) : null}
            {v.o_length ? (<>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", margin: "4px 0 8px" }}>
                <button type={"button"} onClick={v.lenDown} aria-label={"One day less"} style={{ width: "60px", height: "60px", border: "0", borderRadius: "30px", background: "var(--o-fill)", color: "inherit", fontSize: "30px", lineHeight: "1", cursor: "pointer" }}>
                  {"−"}
                </button>
                <output htmlFor={"ob-len"} style={{ textAlign: "center", fontSize: "76px", lineHeight: "1", fontWeight: "500", fontVariantNumeric: "tabular-nums" }}>
                  {v.len}
                  <span style={{ display: "block", fontSize: "18px", lineHeight: "1.3", fontWeight: "500", color: v.soft }}>
                    {"days"}
                  </span>
                </output>
                <button type={"button"} onClick={v.lenUp} aria-label={"One day more"} style={{ width: "60px", height: "60px", border: "0", borderRadius: "30px", background: "var(--o-fill)", color: "inherit", fontSize: "30px", lineHeight: "1", cursor: "pointer" }}>
                  {"+"}
                </button>
              </div>
              <input id={"ob-len"} className={"stage"} type={"range"} min={"18"} max={"60"} step={"1"} value={v.len} aria-label={"Cycle length in days"} onChange={v.setLen} onInput={v.setLen} style={{ width: "100%" }} />
            </>) : null}
            {v.hasRows ? (<>
              <div className={"roll"} style={{ display: "flex", flexDirection: "column", gap: "14px", minHeight: "0" }}>
                {(v.rows || []).map((w, w_i) => (<Fragment key={w_i}>
                  <div>
                    <div style={{ marginBottom: "6px", fontSize: "17px", lineHeight: "22px", fontWeight: "600" }}>
                      {w.name}
                    </div>
                    <div role={"group"} aria-label={w.name} style={{ display: "flex", gap: "6px" }}>
                      {(w.opts || []).map((o, o_i) => (<Fragment key={o_i}>
                        <button type={"button"} onClick={o.pick} aria-pressed={o.on} style={{ flex: "1 1 auto", minHeight: "46px", padding: "0 8px", border: "0", borderRadius: "16px", background: o.bg, color: o.fg, fontSize: "16px", fontWeight: "500", cursor: "pointer" }}>
                          {o.name}
                        </button>
                      </Fragment>))}
                    </div>
                  </div>
                </Fragment>))}
              </div>
            </>) : null}
            {v.o_allow ? (<>
              <div>
                {(v.gates || []).map((g, g_i) => (<Fragment key={g_i}>
                  <button type={"button"} role={"switch"} aria-checked={g.on} onClick={g.pick} style={{ display: "flex", alignItems: "center", gap: "14px", width: "100%", minHeight: "70px", padding: "8px 0", border: "0", borderTop: "1px solid var(--o-rule)", background: "transparent", color: "inherit", textAlign: "left", cursor: "pointer" }}>
                    <span style={{ flex: "1", display: "flex", flexDirection: "column", gap: "2px" }}>
                      <span style={{ fontSize: "18px", lineHeight: "1.25", fontWeight: "600" }}>
                        {g.name}
                      </span>
                      <span style={{ fontSize: "16px", lineHeight: "1.3", color: v.soft }}>
                        {g.why}
                      </span>
                    </span>
                    <span aria-hidden={"true"} style={{ flex: "none", width: "54px", height: "32px", borderRadius: "16px", background: g.track, position: "relative", transition: "background .3s" }}>
                      <span style={{ position: "absolute", top: "3px", left: "3px", width: "26px", height: "26px", borderRadius: "13px", background: g.knob, transform: `translateX(${g.x})`, transition: "transform .3s" }} />
                    </span>
                  </button>
                </Fragment>))}
              </div>
            </>) : null}
            {v.o_home ? (<>
              <div className={"roll"} style={{ minHeight: "0", display: "flex", flexDirection: "column", gap: "10px", margin: "4px -4px 0", padding: "0 4px" }}>
                {(v.cards || []).map((c, c_i) => (<Fragment key={c_i}>
                  <div style={{ padding: "10px 16px", borderRadius: "18px", background: "var(--o-card)" }}>
                    <div style={{ fontSize: "20px", lineHeight: "1.25", fontWeight: "600" }}>
                      {c.name}
                    </div>
                    <div style={{ marginTop: "2px", fontSize: "16px", lineHeight: "1.35", color: "var(--o-soft)" }}>
                      {c.why}
                    </div>
                  </div>
                </Fragment>))}
              </div>
              <div style={{ flex: "none" }}>
                <div style={{ margin: "12px 0 8px", fontSize: "16px", lineHeight: "1.35", fontWeight: "600" }}>
                  {"Bring what you already have"}
                </div>
                <div style={{ display: "flex", gap: "8px" }}>
                  {(v.bring || []).map((c, c_i) => (<Fragment key={c_i}>
                    <button type={"button"} onClick={c.pick} aria-pressed={c.on} style={{ flex: "1 1 auto", minHeight: "46px", padding: "0 8px", border: "1.5px solid var(--o-edge)", borderRadius: "23px", background: c.bg, color: c.fg, fontSize: "16px", fontWeight: "500", cursor: "pointer" }}>
                      {c.name}
                    </button>
                  </Fragment>))}
                </div>
              </div>
            </>) : null}
            {v.hasPhase ? (<>
              <div style={{ display: "flex", justifyContent: "space-between", marginTop: "12px" }}>
                {(v.phases || []).map((h, h_i) => (<Fragment key={h_i}>
                  <span style={{ display: "flex", alignItems: "center", gap: "6px", height: "28px", padding: "0 9px", borderRadius: "14px", background: h.bg, color: h.fg, fontSize: "15px", fontWeight: "500" }}>
                    <span aria-hidden={"true"} style={{ width: "9px", height: "9px", borderRadius: "5px", background: h.dot }} />
                    {h.name}
                  </span>
                </Fragment>))}
              </div>
            </>) : null}
            <p aria-live={"polite"} style={{ margin: "10px 0 0", minHeight: v.replyMin, fontSize: "17px", lineHeight: "1.35", fontWeight: "500", color: v.replyInk }}>
              {v.reply}
            </p>
            {v.hasPhase ? (<>
              <p style={{ margin: "3px 0 0", fontSize: "15px", lineHeight: "1.35", color: v.soft }}>
                {v.phaseNote}
              </p>
            </>) : null}
            <div style={{ flex: v.obGrow }} />
            <button type={"button"} onClick={v.obNext} style={{ flex: "none", minHeight: "58px", marginTop: "12px", border: "0", borderRadius: "29px", background: v.pBg, color: v.pFg, fontSize: "19px", fontWeight: "600", cursor: "pointer" }}>
              {v.primary}
            </button>
            {v.hasSecond ? (<>
              <button type={"button"} onClick={v.second} style={{ flex: "none", minHeight: "48px", marginTop: "4px", border: "0", background: "transparent", color: "inherit", fontSize: "17px", fontWeight: "500", cursor: "pointer" }}>
                {v.secondLabel}
              </button>
            </>) : null}
          </div>
        </>) : null}
        {v.isNote ? (<>
          <div className={"dark"} ref={v.noteRef} style={{ position: "absolute", left: "24px", right: "24px", bottom: "34px", display: "flex", flexDirection: "column", color: "var(--o-ink)" }}>
            <h1 ref={v.titleRef} tabIndex={-1} style={{ margin: "0 0 10px", textWrap: "balance", fontSize: "40px", lineHeight: "1.05", fontWeight: "500" }}>
              {v.title}
            </h1>
            <p style={{ margin: "0", fontSize: "18px", lineHeight: "1.4", color: "var(--o-soft)", overflowWrap: "anywhere" }}>
              {v.body}
            </p>
            <p aria-live={"polite"} style={{ margin: "6px 0 14px", minHeight: "22px", fontSize: "16px", lineHeight: "1.4", fontWeight: "500", color: "var(--o-strong)" }}>
              {v.said}
            </p>
            {v.hasPrimary ? (<>
              <button type={"button"} onClick={v.act} style={{ minHeight: "58px", border: "0", borderRadius: "29px", background: "var(--o-btn)", color: "var(--o-onbtn)", fontSize: "19px", fontWeight: "600", cursor: "pointer" }}>
                {v.primary}
              </button>
            </>) : null}
            {v.hasResend ? (<>
              <button type={"button"} onClick={v.resend} aria-disabled={v.waiting} style={{ minHeight: "48px", marginTop: "6px", border: "0", background: "transparent", color: v.resendInk, fontSize: "17px", fontWeight: "500", cursor: "pointer" }}>
                {v.resendLabel}
              </button>
            </>) : null}
            {v.hasSecond ? (<>
              <button type={"button"} onClick={v.second} style={{ minHeight: "48px", border: "0", background: "transparent", color: "var(--o-ink)", fontSize: "17px", fontWeight: "500", cursor: "pointer" }}>
                {v.secondLabel}
              </button>
            </>) : null}
          </div>
        </>) : null}
        <div style={{ position: "absolute", left: "24px", right: "24px", bottom: "40px", pointerEvents: v.introPointer, display: "flex", flexDirection: "column", alignItems: "stretch", gap: "22px" }}>
          {v.b0 ? (<>
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "26px", textAlign: "center" }}>
              <div className={"rise"} style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                <h1 style={{ margin: "0", textWrap: "balance", fontSize: "42px", lineHeight: "1.05", fontWeight: "500" }}>
                  {"Press and hold"}
                </h1>
                <p aria-live={"polite"} style={{ margin: "0", fontSize: "18px", lineHeight: "1.4", color: "var(--o-soft)" }}>
                  {v.holdHint}
                </p>
              </div>
              <button type={"button"} aria-label={"Press and hold to open the flower"} onPointerDown={v.holdStart} onPointerUp={v.holdEnd} onPointerLeave={v.holdEnd} onPointerCancel={v.holdEnd} onClick={v.holdClick} onContextMenu={v.noMenu} style={{ position: "relative", width: "104px", height: "104px", padding: "0", border: "0", borderRadius: "50%", background: "transparent", touchAction: "none", cursor: "pointer" }}>
                <span className={"ring"} style={{ position: "absolute", inset: "8px", borderRadius: "50%", border: "1.5px solid var(--o-acc)" }} />
                <span style={{ position: "absolute", inset: "26px", borderRadius: "50%", background: "var(--o-hold)" }} />
                <svg aria-hidden={"true"} viewBox={"0 0 104 104"} style={{ position: "absolute", inset: "0", transform: "rotate(-90deg)" }}>
                  <circle ref={v.arcRef} cx={"52"} cy={"52"} r={"49"} fill={"none"} stroke={"var(--o-acc)"} strokeWidth={"4"} strokeLinecap={"round"} strokeDasharray={"308"} strokeDashoffset={"308"} />
                </svg>
              </button>
            </div>
          </>) : null}
          {v.b1 ? (<>
            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              <p className={"rise"} ref={v.dayRef} aria-hidden={"true"} style={{ margin: "0", fontSize: "18px", fontWeight: "600", color: "var(--o-acc)" }}>
                {"Day 1"}
              </p>
              <h1 className={"rise"} style={{ margin: "0", textWrap: "balance", fontSize: "37px", lineHeight: "1.06", fontWeight: "500" }}>
                {"Twenty-eight petals, one for each day."}
              </h1>
              <p className={"rise late"} style={{ margin: "0", fontSize: "18px", lineHeight: "1.4", color: "var(--o-soft)" }}>
                {"Your cycle may be 24 days, or 35, or never the same twice. FEMME learns yours."}
              </p>
            </div>
          </>) : null}
          {v.b2 ? (<>
            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              <div className={"chips rise"} ref={v.chipsRef} role={"group"} aria-label={"What you can track"} style={{ display: "flex", gap: "8px", overflowX: "auto", margin: "0 -24px 6px", padding: "0 24px" }}>
                {(v.groups || []).map((g, g_i) => (<Fragment key={g_i}>
                  <button type={"button"} onClick={g.pick} aria-pressed={g.on} style={{ flex: "none", minHeight: "44px", padding: "0 16px", border: "0", borderRadius: "22px", background: g.bg, color: g.fg, fontSize: "16px", fontWeight: "500", whiteSpace: "nowrap", cursor: "pointer" }}>
                    {g.name}
                  </button>
                </Fragment>))}
              </div>
              <h1 className={"rise"} style={{ margin: "0", textWrap: "balance", fontSize: "35px", lineHeight: "1.06", fontWeight: "500" }}>
                {"Your body doesn’t keep things separate."}
              </h1>
              <p className={"rise late"} aria-live={"polite"} style={{ margin: "0", minHeight: "50px", fontSize: "18px", lineHeight: "1.4", color: "var(--o-soft)" }}>
                {v.ask}
              </p>
            </div>
          </>) : null}
          {v.b3 ? (<>
            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              <h1 className={"rise"} style={{ margin: "0", textWrap: "balance", fontSize: "37px", lineHeight: "1.06", fontWeight: "500" }}>
                {"It changes as you change."}
              </h1>
              <p className={"rise late"} style={{ margin: "0", fontSize: "18px", lineHeight: "1.4", color: "var(--o-soft)" }}>
                {"Every stage, or only the ones you live."}
              </p>
              <label htmlFor={"life-stage"} style={{ marginTop: "8px", fontSize: "22px", fontWeight: "600", color: "var(--o-acc)" }}>
                {v.stageName}
              </label>
              <input id={"life-stage"} className={"stage"} type={"range"} min={"0"} max={"5"} step={"0.01"} value={v.stageValue} aria-valuetext={v.stageName} onChange={v.setStage} onInput={v.setStage} style={{ width: "100%" }} />
            </div>
          </>) : null}
          {v.b4 ? (<>
            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              <h1 className={"rise"} style={{ margin: "0", textWrap: "balance", fontSize: "37px", lineHeight: "1.06", fontWeight: "500" }}>
                {"It only opens for you."}
              </h1>
              <p className={"rise late"} style={{ margin: "0", fontSize: "18px", lineHeight: "1.4", color: "var(--o-soft)" }}>
                {"Nobody sees your records unless you let them in. You choose what they see, and you can close it again."}
              </p>
            </div>
          </>) : null}
          {v.b5 ? (<>
            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              <h1 className={"rise dawn"} style={{ margin: "0", textWrap: "balance", fontSize: "44px", lineHeight: "1.04", fontWeight: "500" }}>
                {"This one is yours."}
              </h1>
              <p className={"rise dawn2"} style={{ margin: "0", fontSize: "18px", lineHeight: "1.4", color: "var(--o-soft)" }}>
                {"Look after yourself and it grows. By the end of the year, it’s a garden."}
              </p>
              <div className={"rise dawn2"} style={{ display: "flex", flexDirection: "column", gap: "6px", marginTop: "14px" }}>
                <button type={"button"} onClick={v.toCreate} style={{ minHeight: "58px", border: "0", borderRadius: "29px", background: "var(--o-btn)", color: "var(--o-onbtn)", fontSize: "19px", fontWeight: "600", cursor: "pointer" }}>
                  {"Create my account"}
                </button>
                <button type={"button"} onClick={v.toSignin} style={{ minHeight: "48px", border: "0", background: "transparent", color: "var(--o-ink)", fontSize: "17px", fontWeight: "500", cursor: "pointer" }}>
                  {"I already have an account"}
                </button>
              </div>
            </div>
          </>) : null}
          {v.mid ? (<>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <span ref={v.dotsRef} aria-hidden={"true"} style={{ display: "flex", gap: "8px" }}>
                {(v.dots || []).map((d, d_i) => (<Fragment key={d_i}>
                  <span style={{ width: d.w, height: "8px", borderRadius: "4px", background: d.c, transition: "width .5s, background .5s" }} />
                </Fragment>))}
              </span>
              <button type={"button"} onClick={v.next} style={{ minHeight: "54px", padding: "0 30px", border: "0", borderRadius: "27px", background: "var(--o-btn)", color: "var(--o-onbtn)", fontSize: "18px", fontWeight: "600", cursor: "pointer" }}>
                {"Next"}
              </button>
            </div>
          </>) : null}
        </div>
      </div>
    </>
  );
}
