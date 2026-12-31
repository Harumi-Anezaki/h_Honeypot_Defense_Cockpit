# 手順書：おとりをVPSに置く

サーバーを初めて借りる人のための手順です。上から順に進めてください。途中で止めても、手順7までは外から攻撃は届きません。

> **この設定は、まだ本物のVPSで試していません。** うまくいかない時は、表示された文を控えて、そこで止めてください。手順6の点検に合格するまで、公開しないでください。

このページの `203.0.113.5` は、自分のサーバーのIPアドレスに読み替えます。「PC」は自分のPCの PowerShell（リポジトリのフォルダーで開く）、「サーバー」はSSHで入った後の画面です。

## 1. 業者に許可をもらう

契約の前に問い合わせます。

> 件名：VPSでのハニーポット設置の可否について
>
> VPSの契約を検討している個人です。学習のため、次の内容のハニーポットを設置したいと考えています。利用規約上、問題がないかご教示ください。
>
> ・HTTP（80番ポート）への不正なアクセスを受け、内容を記録するだけのプログラムです。
> ・受け取った内容は実行せず、送られたファイルも保存しません。
> ・サーバーから外部への攻撃、スキャン、通知は行いません。プログラムからの外向き通信は、ファイアウォールで遮断します。
> ・ほかの用途と共用しない、専用のVPSで運用します。
>
> 設置できない場合や、条件・事前の申請が必要な場合は、あわせてお知らせください。

「置いてよい」という返事を保存します。断られたら、別の業者に問い合わせます。

## 2. 契約する

- **OS**：Ubuntu 24.04 LTS（22.04 と 26.04 でもよい）
- **メモリ**：1GB以上をすすめる
- **種類**：専用のIPv4アドレスが付く、仮想マシン型（KVMなど）のVPS。Oracle Cloud は、この設定で起動できなくなるおそれがあるため使えない
- **業者側の通信制限**（パケットフィルター、セキュリティグループなど）があれば、TCPの22番だけを許可する

ほかの目的に使っているサーバーは使いません。個人のファイルやパスワードも置きません。

## 3. 鍵を作って、サーバーに入る

PCで、サーバーに入るための鍵と、ログを取るだけの鍵を作ります。1つ目には合言葉を付け、2つ目は何も入力せずに Enter を2回押します。

```powershell
ssh-keygen -t ed25519 -f "$HOME\.ssh\honeypot_admin"
ssh-keygen -t ed25519 -f "$HOME\.ssh\honeypot_logs"
```

`.pub` が付くファイルは人に渡してよい「公開鍵」、付かないファイルは誰にも渡さない「秘密鍵」です。

業者の画面で公開鍵を登録できるなら、`honeypot_admin.pub` の中身を登録します。登録できない時は、業者から知らされたユーザー名（`ubuntu` や `root`）で、次のように送ります。

```powershell
Get-Content "$HOME\.ssh\honeypot_admin.pub" | ssh ubuntu@203.0.113.5 "mkdir -p -m 700 ~/.ssh && tr -d '\r' >> ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys"
```

**業者から渡されたユーザーが `root` だけの時**は、サーバーに `root` で入り、自分用のユーザー `hpadmin` を作ります。以降は `ubuntu` を `hpadmin` に読み替えます。

```bash
adduser hpadmin
usermod -aG sudo hpadmin
install -d -m 700 -o hpadmin -g hpadmin /home/hpadmin/.ssh
install -m 600 -o hpadmin -g hpadmin /root/.ssh/authorized_keys /home/hpadmin/.ssh/authorized_keys
```

PCから、鍵で入れることを確かめます。

```powershell
ssh -i "$HOME\.ssh\honeypot_admin" ubuntu@203.0.113.5
```

## 4. ファイルを送って、準備する

PCで実行します。

```powershell
Copy-Item "$HOME\.ssh\honeypot_logs.pub" infra\log-key.pub
ssh -i "$HOME\.ssh\honeypot_admin" ubuntu@203.0.113.5 "mkdir -p honeypot"
scp -i "$HOME\.ssh\honeypot_admin" -r collector infra ubuntu@203.0.113.5:honeypot/
```

サーバーで実行します。数分かかります。

```bash
cd ~/honeypot
sudo bash infra/setup.sh
sudo reboot
```

これで、ファイアウォール、おとり、ログの保存（30日）が動きます。おとりに届くのは、まだサーバー自身からの通信だけです。

## 5. パスワードで入れないようにする

再起動を1分ほど待ち、**鍵を使って**サーバーに入り直してから実行します。

```bash
cd ~/honeypot
sudo bash infra/lock-ssh.sh
```

この画面を閉じずに、別の画面からもう一度入れることを確かめます。入れない時は、表示された戻し方を実行します。

## 6. 点検する

```bash
sudo bash infra/check.sh
```

最後に「すべて合格しました。」と出れば次へ進めます。「不合格」が1つでもあれば、公開しません。

## 7. 公開する

1. 業者側の通信制限で、TCPの80番を許可する。
2. サーバーで実行する。点検がもう一度行われ、合格した時だけ公開される。

   ```bash
   sudo bash infra/publish.sh open
   ```

### 公開した直後の確認

1. スマートフォンのWi-Fiを切り、`http://203.0.113.5/my-phone-test` を開く。「Not Found」と出れば届いている。
2. スマートフォンで「IPアドレス 確認」を検索し、自分のアドレスを控える。
3. 手順8でログを取り、`/my-phone-test` の送信元が、控えたアドレスと同じであることを確かめる。`172.` で始まるアドレスなら、送信元が正しく記録されていないので、公開をやめる。
4. `sudo bash infra/check.sh` をもう一度実行し、すべて合格することを確かめる。

## 8. 記録を見る

PCで実行します。初めての時だけ、本物の記録と混ざらないように、試した時のフォルダー `dashboard/data/live` を削除し、国を判定するデータを取ります。

```powershell
npm.cmd --prefix dashboard run geoip
```

見たい時に、次を実行します。1行目でログを取り、2行目で画面を起動します。

```powershell
py tools/fetch_logs.py 203.0.113.5
npm.cmd --prefix dashboard start
```

`http://127.0.0.1:5173` を開き、「データ」を「実ログ」に切り替えます。画面を開いたまま1行目を実行し直すと、新しい記録が加わります。

## 9. 週に1回すること

```bash
cd ~/honeypot
sudo bash infra/setup.sh
sudo bash infra/check.sh
```

1つ目で更新し、2つ目で点検します。点検の間、おとりは数秒止まります。業者の管理画面で、サーバーからの送信量が急に増えていないことも見ます。

## すぐに止める時

次のどれかがあれば、すぐに止めます。

- 点検で「不合格」が出た
- 業者から、不審な通信について連絡が来た
- 送信量が急に増えた

```bash
sudo bash infra/publish.sh close
```

点検の「おとりから外へ出ようとした記録がない」や「禁止した操作が試された記録がない」が不合格なら、侵入された疑いがあります。

1. PCで `py tools/fetch_logs.py 203.0.113.5` を実行し、ログを取る。
2. 業者の管理画面でサーバーを止め、削除する。**掃除して使い続けない。**
3. 続ける場合は、手順2からやり直し、鍵も作り直す。

## やめる時

1. ログが必要なら、手順8の方法で取る。
2. 業者の画面でサーバーを削除し、契約を解約する。止めただけでは、料金がかかり続けることが多い。
