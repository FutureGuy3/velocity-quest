# Firebase の準備の手順(段階4)

2026-12-07 作成。依頼者がパソコンで行う(30分〜1時間、1回だけ)。Firebase の画面は英語のことがある。表記や並びは時期によって少し変わるので、ここに書いた名前に近いものを選ぶ。

使う Google アカウント:Firebase のプロジェクトの持ち主になるアカウント(依頼者の普段のもの)。

## 1. プロジェクトを作る

1. パソコンのブラウザで https://console.firebase.google.com/ を開き、Google アカウントでログインする。
2. 「プロジェクトを作成」(Create a project / Get started by setting up a Firebase project)を押す。
3. プロジェクト名に `velocity-quest` と入れる(使われていれば後ろに文字が足される。そのままでよい)。規約に同意して続ける。
4. 「Gemini in Firebase」を聞かれたら、オフでよい。
5. 「Google アナリティクス」はオフにする(使わない)。
6. 「プロジェクトを作成」を押し、できたら「続行」。

料金プランは無料の Spark のまま(クレジットカードの登録は要らない。アップグレードを勧められても断る)。

## 2. ウェブアプリを登録して、設定の値を控える

1. プロジェクトのトップ(Project Overview)で、「アプリを追加」から「ウェブ」(`</>` の印)を選ぶ。
2. アプリのニックネームに `velocity-quest-web` と入れる。「Firebase Hosting も設定する」のチェックは外したまま。
3. 「アプリを登録」を押すと、次のような設定の値が出る。

   ```
   const firebaseConfig = {
     apiKey: "…",
     authDomain: "….firebaseapp.com",
     projectId: "…",
     storageBucket: "…",
     messagingSenderId: "…",
     appId: "…"
   };
   ```

4. この `firebaseConfig` の部分をまるごとコピーして、Claude に送る(秘密の値ではない。アプリに書いて公開するもので、守りは 5. のルールで行う)。
5. 「コンソールに進む」を押す(SDK の追加の説明は読み飛ばしてよい。Claude がアプリに入れる)。

あとで見直すときは、左上の歯車 →「プロジェクトの設定」→ 下の「マイアプリ」に同じ値がある。

## 3. Google ログインを有効にする

1. 左のメニューの「構築」(Build)→「Authentication」→「始める」(Get started)。
2. 「ログイン方法」(Sign-in method)のタブで「Google」を選ぶ。
3. 「有効にする」をオンにし、「プロジェクトのサポートメール」に自分のアドレスを選んで「保存」。
4. 「設定」(Settings)のタブ →「承認済みドメイン」(Authorized domains)→「ドメインの追加」で `futureguy3.github.io` を足す(`https://` や `/velocity-quest/` は付けない)。

## 4. データベース(Firestore)を作る

1. 左のメニューの「構築」→「Firestore Database」→「データベースの作成」。
2. 版(エディション)を聞かれたら「Standard」。データベース ID は `(default)` のまま。
3. ロケーションは **`asia-northeast1`(東京)** を選ぶ(あとから変えられない)。
4. 「本番環境モード」(Start in production mode)を選んで「作成」。

この時点では、誰もデータを読み書きできない(本番環境モードの初めのルールはすべて拒否)。アプリを作ったあとで、Claude が書いたルールを「ルール」のタブに貼り付けて公開する(作るときに案内する)。

## 5. Claude に渡すもの

- 2. の `firebaseConfig`
- 管理者にする Google アカウントのメールアドレス(許可の一覧を直せる人。ルールに書く)
- 最初に許可する人のメールアドレス(テスト版で試す娘さんの分など)は、アプリの管理者の画面で入れるので、今は要らない

うまくいかない画面があれば、その画面の写真を送ってもらえば Claude が次の操作を伝える。
