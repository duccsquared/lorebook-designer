<template>
  <div class="min-h-screen bg-surface-0 text-text">
    <div class="flex h-screen overflow-hidden">
      <AppSidebar/>
      <div class="flex-1 min-w-0 flex flex-col overflow-hidden">
        <AppTopbar/>
        <main class="flex-1 min-h-0 overflow-hidden">
          <slot/>
        </main>
      </div>
    </div>
    <ToastStack/>
  </div>
</template>
