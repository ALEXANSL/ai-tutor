# Проєкт реалізації

Next.js, TypeScript, Supabase й чинний механізм завдань. Нижче запропоновані контракти. Не створювати паралельну систему користувачів, окремі Google-проєкти для обходу квот чи дублікати публікацій.

## Дані

У M1 сховища немає: дані читаються наживо й не зберігаються ([рішення T1](../adr/youtube-growth.md)). Таблиці нижче стосуються M2 і M3.

Усі приватні записи мають family_id, kind, channel_id, created_at, updated_at. Унікальні ключі та зовнішні зв’язки включають цей контекст. kind ∈ kids, adult. Власник з сесії, channel_id з підтвердженої конфігурації. В API не довіряти family_id клієнта. Відеоідентифікатори регістрозалежні.

| Логічна сутність | Дані, обмеження |
|---|---|
| growth_connection | З M1 це рядок jobs типу youtube.growth.{kind}, як чинні налаштування каналу (ADR-054), окрема таблиця не потрібна. Версія прив’язки, стан, grants, посилання на зашифрований секрет, verified_at. Один активний зв’язок на роль. Заборонений однаковий канал у двох ролях сім’ї |
| growth_video | video_id, published_at, тривалість, формат і спосіб визначення, мова, lesson/deck/course/module/short/parent_video_id, render_revision. Унікальний video_id в контексті |
| growth_batch | source, profile, requested_range, coverage, checksum, revision, status, expires_at, warnings, active. Атомарне перемикання видимої версії |
| growth_fact | batch_id, grain, date_from/to, dimension_key, metric, decimal_value nullable, unit, quality. Унікально за batch + grain + межі + нормалізовані виміри + metric. Порожній вимір — явний sentinel |
| growth_curve | batch, video, elapsed_ratio у [0,1], metric, value. Унікальна точка в профілі. Індекс video + вікно + ratio |
| growth_timeline (таблиці немає) | Межі слайдів читаються щоразу з нашого MP4: кожен слайд починається ключовим кадром. Діють лише коли дата рендера збігається з викладеною, а тривалість з YouTube відрізняється не більш як на 1 с |
| growth_run | run_id, kind, connection_version, profile, window, cursor, attempts, lock_until, heartbeat, state, safe_error, next_run. Один активний lease на ключ |
| growth_action / variant | video, trigger, owner, status, hypothesis, due_at, version, evidence_ref, variant_ref, reason. Часткова унікальність відкритого trigger на відео |
| growth_event | actor, action, target, before_ref, after_ref, occurred_at, request_id. Без секретів. Видалення посилань при очищенні |
| growth_digest | week, version, source_refs, coverage, state, generated_at. Одне поточне видання за тиждень на канал |

Стан після T4 ([міграція](../../supabase/migrations/20261224190000_growth_store.sql)). Є `growth_batches`, `growth_facts`, `growth_videos`, `growth_actions`, `growth_variants`, `growth_events`. Уточнення до таблиці вище:

- Рядок `growth_facts` — один рядок звіту з клітинками у форматі контракту T2, а не одна метрика. Заголовки звітів (межі, стовпці, попередження) лежать у наборі. Рівень рядка перевіряє сама база.
- Набір стає видимим одним викликом `growth_commit_batch`. Він відхиляє чужий сеанс, застарілу ревізію, ті самі файли для другого каналу й відповідь Google для вже зміненого підключення.
- Дані Google посилаються на рядок `jobs` із ключем аналітики. «Вимкнути аналітику» видаляє ключ, і база стирає ці дані тим самим кроком. `growth_purge` прибирає прострочене й залишене, регулярний виклик додає T17.
- Зв’язки, дії й варіанти змінюються лише з номером версії та ідентифікатором запиту. Журнал пише сама база в тій самій транзакції.
- `growth_curve`, `growth_run`, `growth_digest` додають власники задач M3 окремими міграціями.

Індекси з префіксом сім’я + роль + канал для списків, дат і фільтрів. Міграції адитивні, RLS default deny, доступ через батьківську серверну перевірку й forFamily. Для service role обов’язкові явна перевірка власника й складені FK. Перевірити прямий SQL, URL, кеш, підписані файли та чергу на перехресний доступ. Не кешувати приватні сторінки в CDN або офлайн PWA.

## Контракт маршрутів

Префікс /api/parent/youtube-growth/{kind}. Пропонована сторінка /parent/youtube-growth. Серверні адаптери в app/src/server/youtube-growth, спільні типи в app/src/lib/youtube-growth. Імена маршрутів звірити з локальними конвенціями у T1.

| Метод і ресурс | Вхід | Результат |
|---|---|---|
| GET capabilities | роль | безпечний статус, дозволені профілі, обмеження, доступні інтервали |
| POST connect, повернення на чинний GET /api/google/drive/callback | одноразовий state, окремий cookie потоку, сесія, role, TTL, PKCE за підтримки | перевірена прив’язка або відмова без перезапису |
| POST disconnect | version, mode off або revoke, підтвердження | off стирає лише ключ і дані аналітики. revoke відкликає весь доступ Google застосунку. Receipt очищення |
| POST imports/preview, POST imports/commit | приватне посилання або файл, previewId, scope, revision | попередження, контрольні суми, підтверджена ревізія. Preview прив’язане до сесії й TTL |
| POST sync, GET runs/{id} | профіль, період, Idempotency-Key | 202 з runId або попередній запуск |
| GET overview, videos, videos/{id}, videos/{id}/retention | from, to, source, format, subject, language, course, cursor, limit до 100 | дані, профіль, фактичні межі, nextCursor, warnings |
| POST actions, PATCH actions/{id}, POST actions/{id}/variants | target, reason, If-Match, ключ повтору | стан, revision, eventId |
| GET history, digests, costs | фільтри й курсор | тільки дозволені рядки та джерела |
| GET, POST topics, PATCH topics/[id] | спостереження й тема уроку, version | одна картка: спостереження з темою, без окремого маршруту research |
| POST digests | тиждень | чернетка з внутрішнім посиланням |

Успіх має data та meta з source, coverage, fetchedAt, completeness, warnings, requestId. Помилка має code, безпечний message, retryable, requestId. 400 неправильні дати, 401 немає сесії, 403 немає прав, 404 чужий ресурс без підтвердження існування, 409 конфлікт версії чи каналу, 413 завеликий файл, 422 схема, 429 ліміт із Retry-After, 503 тимчасова недоступність. CSRF/Origin для змін. Валідація runtime, allowlist сортів, екранування недовіреного тексту. Зовнішні URL не завантажувати автоматично. Перед комітом worker повторно звіряє version і відкликання.

Окремого callback не створювати: у Google OAuth зареєстрований лише [чинний маршрут](../../app/src/app/api/google/drive/callback/route.ts), який уже розрізняє Drive і YouTube за cookie. Аналітика додає третій потік так само. Новий URI потребував би ручної зміни власником у Google Console.

## Синхронізація та експлуатація

Розділ стосується M3 (T16, T17). У M1 є лише запит під час відкриття або оновлення сторінки з лімітами з рішення T1.

- Стан queued → running → staged → committed. Виходи partial, retry_wait, needs_auth, cancelled, failed. Проміжна ревізія невидима. Незалежні профілі, канали й курсори. Відсутня серія не видаляє попередній успішний звіт. Кожен успішний профіль має власну свіжість.
- Перший запит до 28 завершених днів. Добовий збір повторно запитує останні 7 днів для виправлень, щотижневий — усе збережене вікно, до 90 днів, щоб жоден рядок не був старшим за 30 днів від retrievedAt. Попередній період для порівняння запитувати на вимогу й зберігати за тим самим правилом. Рядок, який не вдалося перечитати вчасно, видалити, а період показати як неповний. Догрузка інтервалами з курсором. Не обіцяти звіт за неповний день. Досяжні межі з відповіді, не з годинника.
- У [vercel.json](../../app/vercel.json) лише щоденні cron, для повторів через хвилини їх замало. Щоденний збір ставити з них, а повтори й відновлення lease — з наявного п’ятихвилинного pg_cron, за зразком [міграції D-210](../../supabase/migrations/20261217100000_d210_studio_supervisor.sql). На tick лише коротка постановка в чергу під прапорцем, без блокування youtube=1, окремий бюджет і пріоритет публікації. Вхід планувальника захищений серверним секретом. Не створювати додатковий cron без перевірки тарифу.
- Lease із heartbeat, відновлення простроченого запуску через останній курсор. Два одночасні запити дають один активний запуск. 401 — одне оновлення, invalid_grant → needs_auth. 403 відрізнити quota, insufficientPermissions, wrong_channel. 429/5xx — Retry-After або затримки 1, 5, 20, 60 хв із jitter, потім ручний повтор. При quota зупинити цей адаптер до відновлення бюджету. Не ховати помилки в нулях.
- Спостереження за кількістю запитів, тривалістю, обсягом, віком останнього успіху, чергою очищення й кодами відмов без сирих відповідей. Сигнал власнику після двох невдалих циклів або 48 год без успішного збору, окремий сигнал про ризик прострочення стирання. Повторні сигнали об’єднати.
- Перемикачі growth_ui, growth_import, growth_read, growth_reporting, growth_timeline, growth_editorial, growth_derived, growth_external. Усі вимкнені за замовчуванням. Перевірка на сервері й у worker. Вимкнення не зупиняє стирання. Дозвіл на похідні операції вузький за операцією, джерелом і строком, самого прапорця недостатньо.
