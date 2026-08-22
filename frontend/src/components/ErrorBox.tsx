export function ErrorBox({ error }: { error: string }) {
  const isConnRefused = error.includes("接続できません") || error.includes("ECONNREFUSED");
  return (
    <div className="notice">
      <h3>データを取得できませんでした</h3>
      {isConnRefused ? (
        <p style={{ margin: 0 }}>
          APIコンテナが起動していない可能性があります。
          <code className="mono"> docker compose ps </code>
          で <code className="mono">api</code> の状態を確認し、
          <code className="mono"> docker compose logs api --tail 100 </code>
          でログを見てください。
        </p>
      ) : (
        <p style={{ margin: 0 }}>APIがエラーを返しました。内容は下記のとおりです。</p>
      )}
      <pre>{error}</pre>
    </div>
  );
}

export function EmptyBox({ children }: { children: React.ReactNode }) {
  return <div className="empty">{children}</div>;
}
