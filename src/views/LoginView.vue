<script setup lang="ts">
import { Compass, Lock, User } from "@element-plus/icons-vue";
import {
  ElButton,
  ElForm,
  ElFormItem,
  ElIcon,
  ElInput,
  ElMessage,
  type FormInstance,
} from "element-plus";
import { reactive, ref } from "vue";
import { useRoute, useRouter } from "vue-router";

import {
  cloudDirect,
  controlEnabled,
  envName,
  type Environment,
} from "@/api/scope";
import { errorMessage } from "@/api/client";
import { useAuthStore } from "@/stores/auth";

const auth = useAuthStore();
const route = useRoute();
const router = useRouter();
const formRef = ref<FormInstance>();
const form = reactive({ username: "", password: "" });
const rules = {
  username: [
    { required: true, message: "请输入用户名", trigger: "blur" },
    {
      pattern: /^[A-Za-z0-9_.-]{3,32}$/,
      message: "用户名格式不正确",
      trigger: "blur",
    },
  ],
  password: [{ required: true, message: "请输入密码", trigger: "blur" }],
};

async function choose(code: Environment) {
  if (auth.loading || !(await auth.choose(code))) return;
  const path = route.query.redirect;
  await router.replace(
    auth.forcePasswordChange
      ? "/force-password"
      : typeof path === "string" && /^\/(?!\/)/.test(path)
        ? path
        : "/dashboard",
  );
}
async function submit(): Promise<void> {
  await formRef.value?.validate();
  try {
    const current = await auth.login(form.username, form.password);
    const redirect =
      typeof route.query.redirect === "string"
        ? route.query.redirect
        : "/dashboard";
    await router.replace(
      current.forcePasswordChange ? "/force-password" : redirect,
    );
  } catch (error) {
    ElMessage.error(errorMessage(error));
  }
}
</script>

<template>
  <main class="login-page">
    <section class="login-art" aria-hidden="true">
      <span>ROAMLY / OPERATIONS</span>
      <h2>城市生活<br />运营工作台</h2>
      <svg viewBox="0 0 440 230" fill="none" aria-hidden="true">
        <path
          d="M-5 209L134 70l93 93L381 9l82 82M-5 110l76-76 170 170 82-82 120 120"
          stroke="#b8b3d8"
          opacity=".27"
          stroke-width="1.5"
        />
        <path
          d="M-5 160h75a36 36 0 0036-36v-30a35 35 0 0135-35h52a32 32 0 0132 32v27a35 35 0 0035 35h52a35 35 0 0035-35V73a35 35 0 0135-35h80"
          stroke="#9189ff"
          stroke-width="9"
        />
        <circle
          cx="106"
          cy="115"
          r="11"
          fill="#ff746b"
          stroke="#27253a"
          stroke-width="5"
        />
        <circle
          cx="225"
          cy="109"
          r="11"
          fill="#f9fafb"
          stroke="#27253a"
          stroke-width="5"
        />
        <circle
          cx="347"
          cy="91"
          r="14"
          fill="#ff746b"
          stroke="#27253a"
          stroke-width="5"
        />
      </svg>
    </section>
    <section class="login-panel" aria-labelledby="login-title">
      <div class="login-brand">
        <span class="login-brand__mark"><Compass /></span>
        <div><strong>Roamly</strong><span>平台管理</span></div>
      </div>
      <div class="login-copy">
        <h1 id="login-title">
          {{ auth.principal ? "选择工作环境" : "登录运营工作台" }}
        </h1>
        <p v-if="cloudDirect">{{ envName() }}</p>
      </div>
      <section v-if="controlEnabled" class="login-options">
        <p v-if="auth.issue" role="alert" class="error-text">
          {{ auth.issue }}
        </p>
        <template v-if="auth.principal">
          <p>{{ auth.principal }}，请选择本次操作的环境。</p>
          <button
            v-for="env in auth.environments"
            :key="env.code"
            class="workspace-link"
            :disabled="auth.loading"
            @click="choose(env.code)"
          >
            {{ env.name }}
            <small>{{ env.online ? "可连接" : "查看离线状态" }} →</small>
          </button>
          <p v-if="!auth.environments.length">此账号尚未绑定工作环境。</p>
          <ElButton text @click="auth.logout()">退出统一登录</ElButton>
        </template>
        <template v-else>
          <p>使用平台统一身份登录，按环境验证操作权限。</p>
          <a class="sso-login" href="/control/login">统一登录 →</a>
          <ElButton
            v-if="auth.issue"
            text
            :loading="auth.loading"
            @click="auth.initialize(false)"
            >重试</ElButton
          >
        </template>
      </section>
      <ElForm
        v-else
        ref="formRef"
        :model="form"
        :rules="rules"
        label-position="top"
        @submit.prevent="submit"
      >
        <ElFormItem label="用户名" prop="username">
          <ElInput
            v-model="form.username"
            size="large"
            autocomplete="username"
            placeholder="请输入用户名"
          >
            <template #prefix
              ><ElIcon><User /></ElIcon
            ></template>
          </ElInput>
        </ElFormItem>
        <ElFormItem label="密码" prop="password">
          <ElInput
            v-model="form.password"
            size="large"
            type="password"
            autocomplete="current-password"
            show-password
            placeholder="请输入密码"
            @keyup.enter="submit"
          >
            <template #prefix
              ><ElIcon><Lock /></ElIcon
            ></template>
          </ElInput>
        </ElFormItem>
        <ElButton
          class="login-submit"
          type="primary"
          size="large"
          native-type="submit"
          :loading="auth.loading"
        >
          登录
        </ElButton>
      </ElForm>
    </section>
  </main>
</template>

<style scoped>
.login-page {
  display: grid;
  min-height: 100vh;
  padding: 36px 20px;
  background: var(--roamly-bg);
  place-items: center;
}

.login-panel {
  width: min(420px, 100%);
  padding: 34px;
  background: var(--roamly-surface);
  border: 1px solid var(--roamly-border);
  border-radius: var(--roamly-content-radius);
  box-shadow: var(--roamly-shadow);
  animation: login-panel-enter 240ms ease both;
}

.login-brand {
  display: flex;
  align-items: center;
  gap: 12px;
}

.login-brand__mark {
  display: grid;
  width: 38px;
  height: 38px;
  color: #fff;
  background: var(--roamly-primary);
  border-radius: 6px;
  place-items: center;
}

.login-brand__mark svg {
  width: 22px;
}

.login-brand div {
  display: grid;
}

.login-brand strong {
  font-size: 18px;
}

.login-brand span:not(.login-brand__mark) {
  color: var(--roamly-muted);
  font-size: 12px;
}

.login-copy {
  margin: 42px 0 28px;
}

.login-copy p {
  margin: 0 0 8px;
  color: var(--roamly-accent);
  font-size: 12px;
  font-weight: 700;
}

.login-copy h1 {
  margin: 0;
  font-size: 27px;
  line-height: 1.3;
}

.login-submit {
  width: 100%;
  margin-top: 8px;
}

.login-submit:hover {
  transform: translateY(-1px);
  box-shadow: 0 6px 16px rgb(255 95 87 / 24%);
}

@keyframes login-panel-enter {
  from {
    opacity: 0;
    transform: translateY(10px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

@media (max-width: 480px) {
  .login-page {
    padding: 0;
    background: var(--roamly-surface);
  }

  .login-panel {
    padding: 28px 22px;
    border: 0;
    box-shadow: none;
  }
}
.login-art {
  display: none;
}
.login-options {
  display: grid;
  gap: 14px;
}
.login-options p {
  font-size: 14px;
  line-height: 1.75;
  color: #656171;
  margin: 0;
}
.login-options .error-text {
  color: var(--roamly-danger);
}
.sso-login,
.workspace-link {
  display: flex;
  align-items: center;
  min-height: 46px;
  justify-content: center;
  padding: 12px 16px;
  background: var(--roamly-primary);
  color: white;
  border: 0;
  border-radius: 6px;
  text-decoration: none;
  font-weight: 600;
  cursor: pointer;
}
.workspace-link {
  justify-content: space-between;
  color: var(--roamly-text);
  background: #f5f5fd;
}
.workspace-link:hover {
  background: #eceafb;
}
.workspace-link small {
  color: #655ac8;
}
@media (min-width: 890px) {
  .login-page {
    grid-template-columns: minmax(380px, 520px) minmax(380px, 440px);
    justify-content: center;
    column-gap: 0;
  }
  .login-panel,
  .login-art {
    width: 100%;
    min-height: 500px;
    display: flex;
    flex-direction: column;
    justify-content: center;
    border-radius: 0 12px 12px 0;
    padding: 42px;
  }
  .login-art {
    position: relative;
    overflow: hidden;
    border-radius: 12px 0 0 12px;
    color: #fff;
    background:
      radial-gradient(ellipse at 98% 6%, #494277, transparent 55%), #25233a;
    justify-content: start;
  }
  .login-art h2 {
    font-size: 40px;
    line-height: 1.3;
    margin-top: 32px;
  }
  .login-art span {
    font-size: 11px;
    letter-spacing: 0.19em;
    color: #ccc8ff;
  }
  .login-art svg {
    width: 100%;
    position: absolute;
    bottom: 0;
    left: 0;
  }
}
</style>
