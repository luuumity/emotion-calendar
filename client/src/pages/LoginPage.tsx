import { useState } from 'react'
import type { FormEvent } from 'react'
import { CapsuleMark } from '../components/Layout'
import { errorMessage, useAuth } from '../context/AuthContext'

export function LoginPage() {
  const { login, register, config } = useAuth()
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const allowRegistration = config.allowRegistration
  const activeMode = allowRegistration ? mode : 'login'
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setError('')
    setSubmitting(true)
    try {
      if (activeMode === 'login') await login(username.trim(), password)
      else await register(username.trim(), password, displayName.trim())
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="auth-shell">
      <section className="auth-art">
        <div className="auth-brand">
          <CapsuleMark size={40} />
          <span>
            情绪日历
            <small className="auth-brand-sub">个人记录与作品主页</small>
          </span>
        </div>

        <div className="auth-copy">
          <h1>
            把每天的感受，
            <br />
            投进扭蛋机。
          </h1>
          <p>诚实地记下每一天的颜色，一起读懂两人的心情。</p>
        </div>

        <div className="auth-machine" aria-hidden="true">
          <div className="auth-machine-glass">
            <span className="mini-ball c1" />
            <span className="mini-ball c2" />
            <span className="mini-ball c3" />
            <span className="mini-ball c4" />
            <span className="mini-ball c5" />
            <span className="mini-ball c6" />
          </div>
          <div className="auth-machine-base">
            <span className="mini-knob" />
          </div>
        </div>

        <ul className="auth-points">
          <li>
            <span className="dot coral" />
            月视图：一眼看到这个月的颜色起伏
          </li>
          <li>
            <span className="dot sage" />
            日视图：拖动色块，撞出一颗扭蛋
          </li>
          <li>
            <span className="dot ink" />
            授权后才互通，理由默认只有自己可见
          </li>
        </ul>
      </section>

      <section className="auth-panel">
        <div className="auth-card">
          {allowRegistration && (
            <div className="auth-tabs">
              <button
                type="button"
                className={activeMode === 'login' ? 'auth-tab active' : 'auth-tab'}
                onClick={() => {
                  setMode('login')
                  setError('')
                }}
              >
                登录
              </button>
              <button
                type="button"
                className={activeMode === 'register' ? 'auth-tab active' : 'auth-tab'}
                onClick={() => {
                  setMode('register')
                  setError('')
                }}
              >
                注册
              </button>
            </div>
          )}

          <form onSubmit={submit} className="auth-form">
            {!allowRegistration && (
              <p className="auth-note">仅限本人使用，不面向公众开放注册和访问。</p>
            )}
            {activeMode === 'register' && (
              <p className="auth-note">
                用户名用来登录，不能重复；昵称是对方看到、称呼你的名字。昵称可以不填，默认和用户名一样。
              </p>
            )}

            <label>
              <span>用户名（登录用）</span>
              <input
                value={username}
                autoComplete="username"
                placeholder="2-20 位，例如 xiaoming 或 小明"
                minLength={2}
                maxLength={20}
                onChange={(event) => setUsername(event.target.value)}
                required
              />
            </label>

            {activeMode === 'register' && (
              <label>
                <span>昵称（对方怎么称呼你）</span>
                <input
                  value={displayName}
                  maxLength={20}
                  placeholder="例如：明明、宝贝；留空就用用户名"
                  onChange={(event) => setDisplayName(event.target.value)}
                />
              </label>
            )}

            <label>
              <span>密码</span>
              <input
                type="password"
                value={password}
                autoComplete={activeMode === 'login' ? 'current-password' : 'new-password'}
                placeholder="至少 6 位"
                onChange={(event) => setPassword(event.target.value)}
                required
              />
            </label>

            {error && <div className="form-error">{error}</div>}

            <button type="submit" className="primary-btn wide" disabled={submitting}>
              {submitting ? '请稍等…' : activeMode === 'login' ? '进入情绪日历' : '创建账号'}
            </button>
          </form>

          {allowRegistration && (
            <p className="auth-foot">
              {activeMode === 'login' ? '还没有账号？' : '已经有账号了？'}
              <button
                type="button"
                className="link-btn"
                onClick={() => {
                  setMode(activeMode === 'login' ? 'register' : 'login')
                  setError('')
                }}
              >
                {activeMode === 'login' ? '注册一个' : '去登录'}
              </button>
            </p>
          )}

          {config.icpNumber && (
            <p className="auth-icp">
              <a href="https://beian.miit.gov.cn" target="_blank" rel="noreferrer">
                {config.icpNumber}
              </a>
            </p>
          )}
        </div>
      </section>
    </div>
  )
}
