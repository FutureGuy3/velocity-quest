# ガイドの原稿の変換(段階3)

依頼者の原稿(`docs/guide-src/`、もとは Shift_JIS。UTF-8 に変換して置いた)を、印にしたがって記事の木構造に変換する。

- `method-main.txt`:本文「マケボイ流スプリントの方法論」。■=章、□=中、◇=小
- `method-articles.txt`:別記事集。■=記事名(次の■まで1記事)、□=大、◇=小
- 共通の印:見出しの末尾の ★ = タップで開く(下の項目も含めて隠す)、行の末尾の ☆ = 別記事へのリンク、行の頭の 《注文》 = Claude への注文(表示しない)、`$…$` や `\\(…\\)` = 数式

アプリのデータを作る(原稿を直したらこれを実行し、js/version.js の版を上げる):

```
node tools/guide/build.mjs
```

確認ページを作る(アプリには入れない):

```
node tools/guide/review.mjs docs/guide-src/method-main.txt docs/guide-src/method-articles.txt <出力.html>
```
