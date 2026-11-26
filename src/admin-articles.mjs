// หลังบ้าน: บทความ (ขั้น 7) — รายการ (ร่าง/เผยแพร่), สร้าง/แก้, พรีวิว (ฝั่งเซิร์ฟเวอร์), ลบ (หน้ายืนยัน), ฉบับร่าง <-> เผยแพร่
// หน้าบทความสาธารณะ (ขั้น 8) อยู่ที่ src/articles-public.mjs — ที่นี่บันทึกลงฐานข้อมูลตามสคีมา (status/published_at/body_html/render_version)
// ความปลอดภัย: ทุกค่าจากฟอร์ม/ฐานข้อมูลแสดงผ่าน html`` (escape) — raw() ใช้ที่เดียว คือ HTML ที่ renderMarkdown เพิ่งสร้างสดในคำขอนี้ (ไม่ใช่ค่าจากฐานข้อมูล/ผู้ใช้โดยตรง)
import { html, raw } from './html.mjs'
import { redirect } from './headers.mjs'
import { route } from './admin.mjs'
import { adminShell, backBar, csrfField, errorBox, flashFromRequest, formatDate, sectionCard, textField } from './admin-ui.mjs'
import { CATEGORIES, categoryLabel } from './categories.mjs'
import { ADMIN_PAGE_SIZE, LIMITS, LOCKED_REVIEWER, articleLimits, countAdminArticles, deleteArticle, getArticle, imageExistsIn, insertArticle, listAdminArticles, resolvePublishedAt, slugTaken, updateArticle, validateArticle } from './articles.mjs'
import { listImages } from './images.mjs'
import { MAX_LENGTH } from './markdown.mjs'

const ARTICLE_MAX_BYTES = 400 * 1024
const parseId = (s) => (/^\d{1,9}$/.test(s) ? Number(s) : null)

route('GET', '/admin/articles', async (ctx) => {
  const rawPage = new URL(ctx.request.url).searchParams.get('page')
  const page = rawPage !== null && /^\d{1,4}$/.test(rawPage) && Number(rawPage) >= 1 ? Number(rawPage) : 1
  const [rows, counts] = await Promise.all([listAdminArticles(ctx.db, { page }), countAdminArticles(ctx.db)])
  const lastPage = Math.max(1, Math.ceil(counts.total / ADMIN_PAGE_SIZE))
  const drafts = rows.filter((r) => r.status !== 'published')
  const published = rows.filter((r) => r.status === 'published')
  const list = (items, label) => (items.length === 0
    ? html`<p class="muted">ไม่มีบทความ</p>`
    : html`<ul class="article-list">${items.map((a) => html`<li class="card article-row">
<div class="article-row-main"><a class="article-row-title" href="/admin/articles/${a.id}">${a.title}</a>
<p class="muted"><span class="chip">${label}</span> ${categoryLabel(a.category) ?? '-'} · แก้ไขล่าสุด ${formatDate(a.updated_at)}${a.status === 'published' ? html` · เผยแพร่ ${formatDate(a.published_at)}` : ''}</p></div>
<div class="article-row-actions"><a class="btn btn-primary btn-sm" href="/admin/articles/${a.id}">แก้ไข</a>${a.status === 'published' ? html`<a class="btn btn-secondary btn-sm" href="/articles/${a.slug}" target="_blank" rel="noopener noreferrer">ดูบนเว็บ</a>` : ''}<a class="btn btn-danger btn-sm" href="/admin/articles/${a.id}/delete">ลบ</a></div>
</li>`)}</ul>`)
  return adminShell(ctx, {
    title: 'บทความ',
    current: 'articles',
    flash: flashFromRequest(ctx.request),
    body: html`${backBar('/admin', 'กลับไปภาพรวม')}
<h1 id="admin-title">บทความ</h1>
<p><a class="btn btn-primary" href="/admin/articles/new">เขียนบทความใหม่</a></p>
<section class="admin-group" aria-labelledby="g-drafts">
<div class="group-head"><h2 id="g-drafts">ฉบับร่าง (${counts.drafts})</h2><p class="muted">ยังไม่แสดงบนเว็บ</p></div>
${list(drafts, 'ฉบับร่าง')}
</section>
<section class="admin-group" aria-labelledby="g-published">
<div class="group-head"><h2 id="g-published">เผยแพร่แล้ว (${counts.published})</h2><p class="muted">แสดงบนเว็บ</p></div>
${list(published, 'เผยแพร่แล้ว')}
</section>
${lastPage > 1 ? html`<nav class="pager" aria-label="แบ่งหน้า"><p class="muted">หน้า ${page} จาก ${lastPage} (หน้าละ ${ADMIN_PAGE_SIZE} รายการ เรียงแก้ไขล่าสุดก่อน)</p>
<div class="btn-group">${page > 1 ? html`<a class="btn btn-secondary btn-sm" href="/admin/articles?page=${page - 1}">ก่อนหน้า</a>` : ''}${page < lastPage ? html`<a class="btn btn-secondary btn-sm" href="/admin/articles?page=${page + 1}">ถัดไป</a>` : ''}</div></nav>` : ''}`,
  })
})

// ---------------------------------------------------------------------------------------------
// ฟอร์ม
// ---------------------------------------------------------------------------------------------
const imageOption = (im, selected) => html`<option value="${im.id}"${selected ? html` selected` : ''}>${im.alt} (${im.width}×${im.height})</option>`

async function articleForm(ctx, { id = null, values, errors = {}, rendered = null, status = 200, notice = null, published = false }) {
  const images = await listImages(ctx.db)
  const errorList = Object.entries(errors).map(([k, msg]) => `${FIELD_NAMES[k] ?? k}: ${msg}`)
  const action = id === null ? '/admin/articles/new' : `/admin/articles/${id}`
  const imageSelect = (name, label, current) => html`<div class="field">
<label for="${name}">${label}</label>
<select class="select" id="${name}" name="${name}" aria-describedby="${name}-help">
<option value="">ไม่ใช้รูป</option>
${images.map((im) => imageOption(im, im.id === current))}
</select>
<p class="help" id="${name}-help">เลือกจากรูปที่อัปโหลดไว้</p>
${errors[name] ? html`<p class="field-error">${errors[name]}</p>` : ''}
<p class="touch-line"><a class="btn btn-secondary btn-sm" href="/admin/images">จัดการรูป (เปิดหน้าอัปโหลด)</a></p>
</div>`
  return adminShell(ctx, {
    title: id === null ? 'เขียนบทความใหม่' : 'แก้ไขบทความ',
    current: 'articles',
    status,
    flash: status === 200 ? flashFromRequest(ctx.request) : null,
    body: html`${backBar('/admin/articles', 'กลับไปรายการบทความ')}
<p class="crumbs"><a href="/admin/articles">บทความ</a> › ${id === null ? 'เขียนใหม่' : 'แก้ไข'}</p>
<h1 id="admin-title">${id === null ? 'เขียนบทความใหม่' : 'แก้ไขบทความ'}</h1>
${notice ? errorBox(notice) : ''}
${errorList.length ? errorBox('บันทึกไม่สำเร็จ — กรุณาแก้ช่องที่มีปัญหา', errorList) : ''}
<form class="admin-form" method="post" action="${action}">
${csrfField(ctx)}
${sectionCard({ id: 'blk-content', title: 'เนื้อหา', desc: 'ชื่อ ที่อยู่ของบทความ (slug) หมวด คำโปรย และเนื้อหา', body: html`
${textField({ id: 'a-title', name: 'title', label: 'ชื่อบทความ', value: values.title, max: LIMITS.title, error: errors.title, required: true })}
${textField({ id: 'a-slug', name: 'slug', label: 'slug (ที่อยู่ของบทความ)', value: values.slug, max: LIMITS.slug, error: errors.slug, help: 'ภาษาอังกฤษพิมพ์เล็ก ตัวเลข และขีด เช่น headache-notes · เว้นว่าง = สร้างจากชื่อให้ · ห้ามใช้คำสงวน (new, edit, page, feed, category ฯลฯ) หรือตัวเลขล้วน · เปลี่ยน slug บทความที่เผยแพร่แล้ว ระบบพาลิงก์เก่าไปที่ slug ใหม่ให้เอง' })}
<div class="field">
<label for="a-category">หมวด</label>
<select class="select" id="a-category" name="category" required${errors.category ? html` aria-invalid="true"` : ''}>
<option value="">— เลือกหมวด —</option>
${CATEGORIES.map((c) => html`<option value="${c.key}"${c.key === values.category ? html` selected` : ''}>${c.label}</option>`)}
</select>
${errors.category ? html`<p class="field-error">${errors.category}</p>` : ''}
</div>
${textField({ id: 'a-summary', name: 'summary', label: 'คำโปรย (สรุปสั้น ๆ)', value: values.summary, max: LIMITS.summary, multiline: true, rows: 3, error: errors.summary })}
${textField({ id: 'a-body', name: 'body_markdown', label: 'เนื้อหา (Markdown)', value: values.body_markdown, max: MAX_LENGTH, multiline: true, rows: 18, error: errors.body_markdown, help: 'รองรับ ## หัวข้อ, **หนา**, *เอียง*, รายการ -, > อ้างอิง, [ข้อความ](ลิงก์) — ไม่รองรับรูป ตาราง และ HTML' })}
` })}
${sectionCard({ id: 'blk-seo', title: 'การแสดงผลและ SEO', desc: 'ข้อความที่แสดงใน Google และผู้เขียนของบทความ — เว้นว่างได้ ระบบใช้ค่าจากชื่อ/คำโปรยให้', body: html`
${textField({ id: 'a-seo-title', name: 'seo_title', label: 'ชื่อสำหรับ Google (ไม่บังคับ)', value: values.seo_title, max: LIMITS.seoTitle, error: errors.seo_title, help: 'เว้นว่าง = ใช้ชื่อบทความ' })}
${textField({ id: 'a-seo-desc', name: 'seo_description', label: 'คำอธิบายสำหรับ Google (ไม่บังคับ)', value: values.seo_description, max: LIMITS.seoDescription, multiline: true, rows: 2, error: errors.seo_description, help: 'เว้นว่าง = ใช้คำโปรย' })}
${textField({ id: 'a-author', name: 'author_name', label: 'ผู้เขียน', value: values.author_name, max: LIMITS.author, error: errors.author_name, help: 'เว้นว่าง = ทีมบรรณาธิการตัวอย่าง (สมมติ)' })}
${textField({ id: 'a-role', name: 'author_role', label: 'ตำแหน่งผู้เขียน', value: values.author_role, max: LIMITS.role, error: errors.author_role })}
<p class="help">ผู้ตรวจทาน: ${LOCKED_REVIEWER.name} — ล็อกไว้ แก้ไม่ได้ (เว็บตัวอย่างไม่ใช้ชื่อแพทย์จริง)</p>
` })}
${sectionCard({ id: 'blk-images', title: 'รูป', desc: 'เลือกจากรูปที่อัปโหลดไว้ในเมนู "รูปภาพ"', body: html`
${imageSelect('cover_image_id', 'รูปปก', values.cover_image_id)}
${imageSelect('og_image_id', 'รูปสำหรับแชร์ลิงก์ (ไม่บังคับ)', values.og_image_id)}
` })}
${sectionCard({ id: 'blk-publish', title: 'การเผยแพร่', desc: 'ตั้งวันที่ แล้วเลือกบันทึกเป็นร่าง เผยแพร่ หรือดูตัวอย่างก่อน', body: html`
<div class="field">
<label for="a-date">วันที่เผยแพร่ (ไม่บังคับ)</label>
<input class="input" id="a-date" name="published_date" type="date" value="${values.published_date}" aria-describedby="a-date-help"${errors.published_date ? html` aria-invalid="true"` : ''}>
<p class="help" id="a-date-help">เว้นว่าง = ใช้วันที่ตอนเผยแพร่ครั้งแรก · ถ้าใส่วันที่ในอนาคต บทความจะยังไม่แสดงบนเว็บจนถึงวันนั้น</p>
${errors.published_date ? html`<p class="field-error">${errors.published_date}</p>` : ''}
</div>
<div class="btn-group">
${published
    ? html`<button class="btn btn-primary" type="submit" name="action" value="publish">บันทึก (คงเผยแพร่)</button>
<button class="btn btn-secondary" type="submit" name="action" value="draft">ยกเลิกเผยแพร่ (กลับเป็นฉบับร่าง)</button>`
    : html`<button class="btn btn-primary" type="submit" name="action" value="draft">บันทึกฉบับร่าง</button>
<button class="btn btn-secondary" type="submit" name="action" value="publish">เผยแพร่</button>`}
<button class="btn btn-secondary" type="submit" name="action" value="preview">ดูตัวอย่าง</button>
</div>
` })}
</form>
${rendered ? html`<section class="card admin-card" aria-labelledby="preview-title"><h2 id="preview-title">ตัวอย่างเนื้อหา (ยังไม่ได้บันทึก)</h2><div class="preview-body">${raw(rendered.html)}</div></section>` : ''}
${id === null ? '' : html`<p><a class="btn btn-danger btn-sm" href="/admin/articles/${id}/delete">ลบบทความนี้</a></p>`}
${backBar('/admin/articles', 'กลับไปรายการบทความ')}`,
  })
}

const FIELD_NAMES = {
  title: 'ชื่อบทความ', slug: 'slug', category: 'หมวด', summary: 'คำโปรย', body_markdown: 'เนื้อหา', cover_image_id: 'รูปปก', og_image_id: 'รูปแชร์',
  seo_title: 'ชื่อสำหรับ Google', seo_description: 'คำอธิบายสำหรับ Google', author_name: 'ผู้เขียน', author_role: 'ตำแหน่งผู้เขียน', published_date: 'วันที่เผยแพร่',
}

const emptyValues = () => ({ title: '', slug: '', summary: '', category: '', body_markdown: '', cover_image_id: '', og_image_id: '', seo_title: '', seo_description: '', author_name: '', author_role: '', published_date: '' })
const valuesFromRow = (a) => ({
  title: a.title, slug: a.slug, summary: a.summary, category: a.category, body_markdown: a.body_markdown, cover_image_id: a.cover_image_id ?? '', og_image_id: a.og_image_id ?? '',
  seo_title: a.seo_title, seo_description: a.seo_description, author_name: a.author_name, author_role: a.author_role, published_date: (a.published_at ?? '').slice(0, 10),
})

route('GET', '/admin/articles/new', (ctx) => articleForm(ctx, { values: emptyValues() }))

const ACTIONS = new Set(['draft', 'publish', 'preview'])

// ใช้ร่วมกันของ สร้าง/แก้: ตรวจ -> (พรีวิว | บันทึก)
async function handleSave(ctx, { id, existing }) {
  const action = ctx.form.get('action')
  if (!ACTIONS.has(action)) return articleForm(ctx, { id, values: emptyValues(), status: 400, notice: 'คำขอไม่ถูกต้อง' })
  const { values, errors, rendered } = await validateArticle(ctx.form, { mode: action, imageExists: (imgId) => imageExistsIn(ctx.db, imgId) })
  const published = existing?.status === 'published'
  if (action === 'preview') return articleForm(ctx, { id, values, errors, rendered, published, status: Object.keys(errors).length ? 422 : 200 })
  if (!errors.slug && values.slug !== '' && await slugTaken(ctx.db, values.slug, id ?? 0)) errors.slug = 'slug นี้ถูกใช้แล้ว กรุณาเปลี่ยน'
  if (Object.keys(errors).length) return articleForm(ctx, { id, values, errors, published, status: 422 })

  const status = action === 'publish' ? 'published' : 'draft'
  const publishedAt = resolvePublishedAt({ status, date: values.published_date, existing: existing?.published_at ?? null })
  let result
  if (id === null) result = await insertArticle(ctx.db, values, rendered.html, { status, publishedAt, limit: articleLimits(ctx.env).count })
  else result = await updateArticle(ctx.db, id, values, rendered.html, { status, publishedAt, previous: existing ? { slug: existing.slug, status: existing.status } : null })
  if (result.full) return articleForm(ctx, { id, values, published, status: 409, notice: `จำนวนบทความเต็มเพดานแล้ว (${articleLimits(ctx.env).count} บทความ) — ลบบทความที่ไม่ใช้ก่อน` })
  if (result.slugTaken) return articleForm(ctx, { id, values, errors: { slug: 'slug นี้ถูกใช้แล้ว กรุณาเปลี่ยน' }, published, status: 422 })
  if (result.badImage) return articleForm(ctx, { id, values, errors: { cover_image_id: 'ไม่พบรูปนี้ (อาจถูกลบไปแล้ว) กรุณาเลือกใหม่' }, published, status: 422 })
  if (result.missing) return null
  const ok = id === null ? 'created' : status === 'published' ? 'published' : 'drafted'
  return redirect(ctx.env, `/admin/articles/${result.id ?? id}?ok=${ok}`, 303)
}

route('POST', '/admin/articles/new', (ctx) => handleSave(ctx, { id: null, existing: null }), { maxBytes: ARTICLE_MAX_BYTES })

route('GET', '/admin/articles/:id', async (ctx) => {
  const id = parseId(ctx.params.id)
  const a = id ? await getArticle(ctx.db, id) : null
  if (!a) return null
  return articleForm(ctx, { id, values: valuesFromRow(a), published: a.status === 'published' })
})

route('POST', '/admin/articles/:id', async (ctx) => {
  const id = parseId(ctx.params.id)
  const existing = id ? await getArticle(ctx.db, id) : null
  if (!existing) return null
  return handleSave(ctx, { id, existing })
}, { maxBytes: ARTICLE_MAX_BYTES })

// ลบ: GET = หน้ายืนยัน (ไม่เปลี่ยนสถานะ) -> POST ลบจริง
route('GET', '/admin/articles/:id/delete', async (ctx) => {
  const id = parseId(ctx.params.id)
  const a = id ? await getArticle(ctx.db, id) : null
  if (!a) return null
  return adminShell(ctx, {
    title: 'ลบบทความ',
    current: 'articles',
    body: html`${backBar(`/admin/articles/${id}`, 'กลับไปแก้ไขบทความ')}
<h1 id="admin-title">ลบบทความนี้?</h1>
<div class="card admin-card">
<p><strong>${a.title}</strong></p>
<p class="muted">${a.status === 'published' ? 'บทความนี้เผยแพร่อยู่' : 'ฉบับร่าง'} · ลบแล้วย้อนกลับไม่ได้</p>
<form method="post" action="/admin/articles/${id}/delete">
${csrfField(ctx)}
<div class="btn-group">
<button class="btn btn-danger" type="submit">ลบบทความ</button>
<a class="btn btn-secondary" href="/admin/articles/${id}">ยกเลิก</a>
</div>
</form>
</div>`,
  })
})

route('POST', '/admin/articles/:id/delete', async (ctx) => {
  const id = parseId(ctx.params.id)
  if (!id || !(await deleteArticle(ctx.db, id))) return null
  return redirect(ctx.env, '/admin/articles?ok=deleted', 303)
})
