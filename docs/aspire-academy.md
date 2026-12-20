# Aspire Academy Limited

Aspire 现在先做一件事：校区开业前，记录每位股东投入了多少钱。

## 谁能用

主账户是 `henry.liu.akl@gmail.com`。

其他股东不用自己注册。把邮箱发给 Henry。Henry 在 Aspire 的「账号」页填写姓名、邮箱和默认密码，对方就可以登录。

已经确认过的登录账号只会被开通 Aspire，原来的密码不会被改掉。如果这个邮箱以前注册过、但还没确认，开通时会确认邮箱，并改成你刚设置的默认密码。

## 账本

首页按股东汇总已确认的出资。借款单独显示，不计入出资合计。

Henry 点「记一笔」即可入账。以前留下的待确认出资，由 Henry 确认后才计入合计。

## 上线

先备份，再按顺序执行：

1. `supabase/migrations/20261219_aspire_rbac_and_finance.sql`
2. `supabase/migrations/20261220_aspire_shareholder_book.sql`

开通账号需要服务器上的 `SUPABASE_SERVICE_ROLE_KEY`。这个密钥只在服务端使用，不会发给浏览器。
