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

## 5. ルールを貼り付ける(アプリを作ったあと。0.41.0 で用意した)

1. 「Firestore Database」→「ルール」(Rules)のタブを開く。
2. 書いてある中身をすべて消し、リポジトリの `firestore.rules` の中身をそのまま貼り付けて「公開」(Publish)。
   - 依頼者には Claude がチャットで中身を渡す。ルールを直したときも、同じように貼り直す。

## 6. 管理者(自分)を許可の一覧に入れる(最初の1回だけ)

アプリの「許可の一覧」の画面は管理者にしか使えないので、最初の1人(管理者)だけは Firebase の画面で入れる。

1. 「Firestore Database」→「データ」(Data)のタブ →「コレクションを開始」(Start collection)。
2. コレクション ID に `allowlist` と入れて「次へ」。
3. ドキュメント ID に、管理者の Google アカウントのメールアドレスを**小文字で**入れる(例:`taro@gmail.com`)。
4. フィールドを2つ入れる:
   - フィールド `admin`、型 `boolean`、値 `true`
   - フィールド `name`、型 `string`、値 は自分の名前(一覧での表示用)
5. 「保存」。

これで、テスト版にそのアカウントでログインすると、設定に「管理者」の欄が出る。娘さんなど、ほかの人はそこの「許可の一覧」から足す。

## Claude に渡すもの

- 2. の `firebaseConfig`(2026-12-07 に受け取り、`js/sync/cloud.js` に入れた)
- 管理者のメールアドレスは渡さなくてよい(6. で Firebase の画面に入れるだけ。アプリやルールには書かない)

うまくいかない画面があれば、その画面の写真を送ってもらえば Claude が次の操作を伝える。

## 7. iPhone・iPad のホーム画面のアプリ用:ログイン後に戻る先の登録(0.53.0)

ホーム画面のアプリでは、ポップアップのログインの結果が届いたり届かなかったりする(2026-12-10 に依頼者の iPad〈iPadOS 18.7.12〉で起きた)。そこで、iPhone・iPad のホーム画面のアプリだけ、画面ごと Google に移り、Google から直接アプリの URL へ戻してもらう方式にした(`js/sync/cloud.js` の startOwnRedirect)。そのために Google Cloud で次を登録する。

1. https://console.cloud.google.com/apis/credentials?project=velocity-quest を開く(Firebase と同じ Google アカウントで)。画面が新しい形なら「Google Auth Platform」→「クライアント」。
2. 「OAuth 2.0 クライアント ID」の「Web client (auto created by Google Service)」を開く。
3. 「承認済みの JavaScript 生成元」に `https://futureguy3.github.io` がなければ追加する。
4. 「承認済みのリダイレクト URI」に次の2つを追加する(もとからある `https://velocity-quest.firebaseapp.com/__/auth/handler` は消さない)。
   - `https://futureguy3.github.io/velocity-quest/`
   - `https://futureguy3.github.io/velocity-quest/preview/`
5. 保存する(反映に数分かかることがある)。
6. 画面の「クライアント ID」(`….apps.googleusercontent.com`)を `js/sync/cloud.js` の GOOGLE_WEB_CLIENT_ID に入れる(秘密の値ではない)。空のあいだは、今までのポップアップの方式のまま。
