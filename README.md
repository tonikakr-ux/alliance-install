# alliance.install CRM

Внутрішня CRM для HVAC-компанії (монтаж кондиціювання та вентиляції): Kanban-дошка, задачі, об'єкти, команда. Дані спільні для всіх і оновлюються без перезавантаження сторінки.

Сайт: https://tonikakr-ux.github.io/alliance-install/

| Файл | Що в ньому |
|---|---|
| `index.html`, `styles.css`, `logo.png` | розмітка й вигляд |
| `app.js` | уся логіка; `supabase-js` підключено з CDN |
| `schema.sql` | таблиці, ролі та правила доступу для Supabase |

Збірки немає: GitHub Pages віддає ці файли як є.

## Перше налаштування Supabase

1. **База.** [SQL Editor](https://supabase.com/dashboard/project/tcfovndjpkmjclrcfraw/sql/new) → вставте весь `schema.sql` → **Run**. Файл можна запускати повторно, дані він не видаляє.
2. **Email без підтвердження.** [Authentication → Sign In / Providers](https://supabase.com/dashboard/project/tcfovndjpkmjclrcfraw/auth/providers) → Email → вимкніть **Confirm email** → Save. Вбудована пошта Supabase призначена лише для тестів, тому листи команді без власного SMTP можуть не дійти.
3. **Перший адмін.** Зареєструйтеся в застосунку, потім виконайте в SQL Editor зі своїм email:

   ```sql
   update public.profiles set app_role = 'admin' where email = 'ВАШ_EMAIL';
   ```

4. **Команда.** Надішліть посилання на сайт. Кожен новий учасник отримує роль «Монтажник», інші ролі адмін призначає в розділі «Команда».
5. **Закрийте реєстрацію**, коли всі зареєструвалися: Authentication → Sign In / Providers → вимкніть **Allow new users to sign up**. Сайт публічний, а кожен зареєстрований бачить усі задачі, адреси й телефони клієнтів.

## Ролі

| | Адміністратор | Виконроб | Монтажник |
|---|---|---|---|
| Бачить усі задачі, об'єкти, команду | так | так | так |
| Створює, редагує, видаляє задачі й об'єкти | так | так | ні |
| Статус, чекліст, коментарі | усі задачі | усі задачі | лише свої задачі |
| Призначає ролі | так | ні | ні |

«Своя» задача: людина в ній відповідальна або серед виконавців. Правила перевіряє сама база (RLS), а не лише інтерфейс.

## Часті дії

**Скинути пароль учаснику** (SQL Editor):

```sql
update auth.users set encrypted_password = extensions.crypt('НОВИЙ_ПАРОЛЬ', extensions.gen_salt('bf'))
where email = 'EMAIL_УЧАСНИКА';
```

**Видалити учасника:** Authentication → Users → Delete user. Його задачі залишаться без відповідального.

**Запустити локально:** `python3 -m http.server 8080` у папці репозиторію, потім http://localhost:8080. Локальна копія працює з тією самою базою.
