<template>
  <span class="flex items-center gap-1 self-start rounded-full bg-[#FFFFFF33] px-2 text-caption font-weight-bold">
    <v-icon size="small" icon="mdi-check-circle" />
    {{ t`Active` }}
  </span>
</template>

<script setup lang="ts">
import { t } from 'ttag'
</script>
