<template>
  <ul class="account-links" role="list" aria-label="各種アカウント">
    <li class="account-github">
      <a href="https://github.com/petaxa" target="_blank" rel="noopener">GitHub</a>
    </li>
    <li class="account-x">
      <a href="https://x.com/damenamepu" target="_blank" rel="noopener">X</a>
    </li>
    <li class="account-zenn">
      <a href="https://zenn.dev/petaxa" target="_blank" rel="noopener">Zenn</a>
    </li>
  </ul>
</template>

<style scoped>
.account-links {
  display: flex;
  flex-wrap: wrap;
  column-gap: 20px;
  row-gap: 8px;
  margin: 0 0 16px;
  padding: 0;
  list-style: none;
}

.account-links a {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding-inline: 3px;
  border-block-end: 1px solid currentColor;
  font-size: 16px;
  line-height: 1.4;
  text-decoration: none;
}

.account-links a:hover {
  color: #d9aa79;
}

.account-links a::before {
  content: "";
  width: 14px;
  height: 14px;
  background-color: currentColor;
  opacity: 0.8;
  mask: var(--account-icon) center / contain no-repeat;
}

.account-github {
  --account-icon: url("../assets/icons/github.svg");
}

.account-x {
  --account-icon: url("../assets/icons/x.svg");
}

.account-zenn {
  --account-icon: url("../assets/icons/zenn.svg");
}
</style>
