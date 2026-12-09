<template>
  <div
    v-if="editMode"
    class="flex fixed top-[5vh] 2xl:left-[22.5vw] xl:left-[21.5vw] left-[20.7vw] phone-portrait:left-[var(--edit-sidebar-width)] phone-portrait:origin-left pr-4 rounded-full cursor-pointer hover:brightness-125 2xl:scale-90 xl:scale-75 scale-[60%]"
    :style="interfaceStore.globalGlassMenuStyles"
    @click="exitEditMode"
  >
    <v-btn icon="mdi-close" size="54" class="bg-[#334a5755] text-[#FFFFFFCC] text-[28px] rounded-full elevation-5" />
    <div class="ml-2 mt-[7px] text-[26px]">{{ t`Exit` }}</div>
  </div>
  <div
    v-if="editMode"
    class="flex fixed top-0 left-0 h-[100vh] w-[22vw] phone-portrait:h-[calc(100%-var(--portrait-palette-height))] phone-portrait:w-[var(--edit-sidebar-width)] bg-[#031C2B]"
  />
  <div
    class="relative flex flex-col justify-start overflow-y-auto text-white edit-panel left-panel h-full phone-portrait:h-[calc(100%-var(--portrait-palette-height))]"
    :class="{ active: editMode }"
  >
    <div :key="forceUpdate" class="bg-[#041e2e99]">
      <div class="pt-1 bg-[#041e2e99] pb-2">
        <div class="flex justify-center w-full bg-[#CBCBCB09] relative">
          <div class="flex 2xl:max-w-[400px] xl:max-w-[330px] lg:max-w-[260px] justify-center 2xl:py-2 py-1 text-md">
            <p class="overflow-hidden 2xl:text-sm text-xs text-ellipsis whitespace-nowrap opacity-60">{{ t`Views` }}</p>
          </div>
          <v-menu offset-y theme="dark">
            <template #activator="{ props: buttonProps }">
              <v-btn
                icon="mdi-dots-vertical"
                size="xs"
                variant="text"
                class="text-sm absolute right-1 top-1/2 -translate-y-1/2"
                v-bind="buttonProps"
              />
            </template>
            <v-list>
              <v-list-item class="hover:bg-white/[0.04]">
                <label class="flex w-full h-full cursor-pointer justify-between">
                  <v-list-item-title>{{ t`Import views` }}</v-list-item-title>
                  <input type="file" accept="application/json" hidden @change="(e: Event) => importViewsGroup(e)" />
                  <v-icon size="20">mdi-upload</v-icon>
                </label>
              </v-list-item>
              <v-list-item @click="exportViewsGroup">
                <div class="flex w-full justify-between">
                  <v-list-item-title>{{ t`Export views` }}</v-list-item-title>
                  <v-icon size="20">mdi-download</v-icon>
                </div>
              </v-list-item>
              <v-list-item @click="openVehicleDefaultsImportModal">
                <div class="flex w-full justify-between">
                  <v-list-item-title class="mr-6">{{ t`Import vehicle defaults` }}</v-list-item-title>
                  <v-icon size="20">mdi-import</v-icon>
                </div>
              </v-list-item>
              <v-list-item @click="toggleSnapToGrid">
                <div class="flex w-full justify-between mt-[6px]">
                  <v-list-item-title>{{ store.snapToGrid ? t`Disable grid` : t`Enable grid` }}</v-list-item-title>
                  <v-icon size="22">{{ store.snapToGrid ? 'mdi-grid' : 'mdi-grid-off' }}</v-icon>
                </div>
              </v-list-item>
              <v-list-item @click="resetViewsGroup">
                <div class="flex w-full justify-between mt-[6px]">
                  <v-list-item-title class="mr-6">{{ t`Reset to default` }}</v-list-item-title>
                  <v-icon size="20" class="mt-[2px]">mdi-reload</v-icon>
                </div>
              </v-list-item>
            </v-list>
          </v-menu>
        </div>
        <VueDraggable v-model="store.currentProfile.views" :animation="150" handle=".view-drag-handle">
          <div
            v-for="view in store.currentProfile.views"
            :key="view.hash"
            class="flex items-center phone-portrait:flex-wrap justify-center border-[1px] border-[#FFFFFF24] rounded-md mx-2 my-[6px] 2xl:p-1 pl-1 pr-[2px] py-[2px] cursor-pointer"
            :class="view === store.currentView ? 'bg-[#CBCBCB64]' : 'bg-[#CBCBCB2A]'"
            @click="selectView(view)"
          >
            <v-icon
              icon="mdi-drag"
              class="view-drag-handle cursor-grab mr-1 -ml-[1px] opacity-40 2xl:text-[24px] xl:text-[22px] text-[18px]"
            />
            <v-divider vertical />
            <p class="overflow-hidden text-sm text-ellipsis ml-3 whitespace-nowrap phone-portrait:flex-1">
              {{ view.name }}
            </p>
            <div class="grow phone-portrait:hidden" />
            <div class="flex phone-portrait:!w-full phone-portrait:justify-between phone-portrait:[&_.icon-btn]:!ml-0">
              <div
                class="icon-btn mdi mdi-eye"
                :class="{ 'mdi-eye-closed': !view.visible }"
                @click.stop="toggleViewVisibility(view)"
              />
              <div class="icon-btn mdi mdi-download" @click.stop="exportView(view)" />
              <div class="icon-btn mdi mdi-content-copy" @click.stop="duplicateView(view)" />
              <div class="icon-btn mdi mdi-cog" @click.stop="renameView(view)" />
              <div class="icon-btn mdi mdi-trash-can" @click.stop="deleteView(view)" />
            </div>
          </div>
        </VueDraggable>
        <div ref="managementContainer" class="flex items-end justify-end w-full gap-x-2 mt-2 mb-2 -ml-3 opacity-80">
          <v-icon size="18" icon="mdi-plus-circle" @click="addNewView" />
          <div>
            <label class="flex items-center justify-center w-full h-full cursor-pointer">
              <input type="file" accept="application/json" hidden @change="(e: Event) => importView(e)" />
              <v-icon size="18" icon="mdi-upload" class />
            </label>
          </div>
        </div>
      </div>
    </div>
    <v-divider />
    <div class="flex justify-center w-full bg-[#CBCBCB09] shrink-0">
      <div class="flex 2xl:max-w-[400px] xl:max-w-[330px] lg:max-w-[260px] justify-center 2xl:py-2 py-1 text-md">
        <p class="overflow-hidden 2xl:text-sm text-xs text-ellipsis whitespace-nowrap opacity-60">
          {{ t`Widgets in ${store.currentView.name}` }}
        </p>
      </div>
    </div>
    <div id="view-widgets-list" class="overflow-y-scroll h-full">
      <ExpansiblePanel
        :key="forceUpdate"
        :compact="interfaceStore.isLg || interfaceStore.isOnSmallScreen ? true : false"
        invert-chevron
        hover-effect
        elevation-effect
        no-bottom-divider
        :is-expanded="store.currentView.widgets.length > 0"
      >
        <template #title>
          <div
            class="flex w-[90%] phone-portrait:w-4/5 phone-portrait:gap-1 justify-between items-center 2xl:text-[18px] xl:text-[16px] lg:text-[14px] phone-portrait:text-sm -mb-3 font-normal ml-2"
          >
            {{ t`Main view area` }}
            <v-badge
              :content="store.currentView.widgets.length"
              color="#3B7B62"
              rounded="md"
              class="ml-10 phone-portrait:!ml-0 2xl:mb-1 opacity-90"
              :class="interfaceStore.isLg || interfaceStore.isOnSmallScreen ? 'scale-75' : ''"
            />
          </div>
        </template>
        <template #content>
          <VueDraggable
            v-model="store.currentView.widgets"
            class="flex flex-col items-center w-full 2xl:px-2 px-0 overflow-x-hidden overflow-y-auto grow my-1"
            :animation="150"
            group="regularWidgetsGroup"
          >
            <TransitionGroup name="fade">
              <div
                v-for="widget in store.currentView.widgets"
                :key="widget.hash"
                class="flex items-center justify-between w-full"
              >
                <div
                  class="flex items-center phone-portrait:flex-wrap justify-center w-full border-[1px] border-[#FFFFFF15] rounded-md 2xl:mx-2 xl:mx-1 my-[3px] 2xl:p-1 pl-1 pr-[2px] py-[2px] cursor-pointer"
                  :class="store.widgetManagerVars(widget.hash).highlighted ? 'bg-[#CBCBCB64]' : 'bg-[#CBCBCB2A]'"
                  @mouseover="store.widgetManagerVars(widget.hash).highlighted = true"
                  @mouseleave="store.widgetManagerVars(widget.hash).highlighted = false"
                >
                  <v-icon
                    icon="mdi-drag"
                    class="cursor-grab mr-1 -ml-[1px] opacity-40 2xl:text-[24px] xl:text-[22px] text-[18px]"
                  />
                  <v-divider vertical />
                  <p
                    class="ml-3 overflow-hidden 2xl:text-sm text-xs text-ellipsis whitespace-nowrap phone-portrait:!ml-1 phone-portrait:w-[calc(100%-2rem)] phone-portrait:whitespace-normal phone-portrait:[overflow-wrap:anywhere]"
                  >
                    {{ widget.name }}
                  </p>
                  <div class="grow" />
                  <v-divider vertical class="opacity-10 mr-[2px]" />
                  <div
                    class="icon-btn mdi mdi-fullscreen"
                    :class="{ 'mdi-fullscreen-exit': store.isFullScreen(widget) }"
                    @click="store.toggleFullScreen(widget)"
                  />
                  <div
                    class="icon-btn mdi mdi-cog"
                    :class="{ 'opacity-20 cursor-not-allowed': !isWidgetConfigurable[widget.component as WidgetType] }"
                    @click="store.widgetManagerVars(widget.hash).configMenuOpen = true"
                  />
                  <div class="icon-btn mdi mdi-trash-can" @click="deleteWidget(widget)" />
                </div>
              </div>
            </TransitionGroup>
          </VueDraggable>
        </template>
      </ExpansiblePanel>
      <ExpansiblePanel
        :compact="interfaceStore.isLg || interfaceStore.isOnSmallScreen ? true : false"
        invert-chevron
        hover-effect
        elevation-effect
        no-bottom-divider
        :is-expanded="store.miniWidgetContainersInCurrentView.length > 0"
      >
        <template #title>
          <div
            class="flex w-[90%] phone-portrait:w-4/5 phone-portrait:gap-1 justify-between items-center 2xl:text-[18px] xl:text-[16px] lg:text-[14px] phone-portrait:text-sm -mb-3 font-normal ml-2"
          >
            {{ t`Top Bar` }}
            <v-badge
              :content="
                store.miniWidgetContainersInCurrentView.reduce((count, container) => {
                  return count + (container.name.startsWith('Top') ? container.widgets.length : 0)
                }, 0)
              "
              color="#3B7B62"
              rounded="md"
              class="ml-10 phone-portrait:!ml-0 2xl:mb-1 opacity-90"
              :class="interfaceStore.isLg || interfaceStore.isOnSmallScreen ? 'scale-75' : ''"
            />
          </div>
        </template>
        <template #content>
          <div
            v-for="miniWidgetContainer in store.miniWidgetContainersInCurrentView"
            :key="miniWidgetContainer.name"
            class="w-full mb-1"
          >
            <div v-if="miniWidgetContainer.name.startsWith('Top')">
              <span class="w-full px-1 2xl:text-sm text-xs text-left select-none text-slate-400">{{
                miniWidgetContainer.name
              }}</span>
              <div class="flex flex-col items-center w-full 2xl:px-3 overflow-x-hidden grow">
                <TransitionGroup name="fade">
                  <div v-if="miniWidgetContainer.widgets.isEmpty()" class="flex items-center justify-between w-full">
                    ---
                  </div>
                  <div
                    v-for="widget in miniWidgetContainer.widgets"
                    :key="widget.hash"
                    class="flex items-center justify-center w-full border-[1px] border-[#FFFFFF15] rounded-md 2xl:mx-2 my-[3px] 2xl:p-1 pl-1 pr-[2px] py-[2px] cursor-pointer"
                    :class="store.miniWidgetManagerVars(widget.hash).highlighted ? 'bg-[#CBCBCB64]' : 'bg-[#CBCBCB2A]'"
                    @mouseover="store.miniWidgetManagerVars(widget.hash).highlighted = true"
                    @mouseleave="store.miniWidgetManagerVars(widget.hash).highlighted = false"
                  >
                    <div class="flex items-center justify-start w-full overflow-auto">
                      <p
                        class="overflow-hidden select-none text-ellipsis whitespace-nowrap 2xl:text-sm text-xs ml-3 phone-portrait:!ml-1 phone-portrait:min-w-0 phone-portrait:whitespace-normal phone-portrait:[overflow-wrap:anywhere]"
                      >
                        {{ widget.name || widget.component }}
                      </p>
                    </div>
                    <v-divider vertical class="opacity-10 mr-1" />
                    <div
                      class="icon-btn mdi mdi-cog"
                      :class="{ 'opacity-20 cursor-not-allowed': !isCogIconEnabled(widget) }"
                      @click="openMiniWidgetConfig(widget)"
                    />
                    <div class="icon-btn mdi mdi-trash-can" @click="deleteMiniWidget(widget)" />
                  </div>
                </TransitionGroup>
              </div>
            </div>
          </div>
        </template>
      </ExpansiblePanel>
      <ExpansiblePanel
        :compact="interfaceStore.isLg || interfaceStore.isOnSmallScreen ? true : false"
        invert-chevron
        hover-effect
        elevation-effect
        :is-expanded="store.miniWidgetContainersInCurrentView.length > 0"
      >
        <template #title>
          <div
            class="flex w-[90%] phone-portrait:w-4/5 phone-portrait:gap-1 justify-between items-center 2xl:text-[18px] xl:text-[16px] lg:text-[14px] phone-portrait:text-sm -mb-3 font-normal ml-2"
          >
            {{ t`Bottom Bar` }}
            <v-badge
              :content="
                store.miniWidgetContainersInCurrentView.reduce((count, container) => {
                  return count + (container.name.startsWith('Bottom') ? container.widgets.length : 0)
                }, 0)
              "
              color="#3B7B62"
              rounded="md"
              class="ml-10 phone-portrait:!ml-0 2xl:mb-1 opacity-90"
              :class="interfaceStore.isLg || interfaceStore.isOnSmallScreen ? 'scale-75' : ''"
            />
          </div>
        </template>
        <template #content>
          <div
            v-for="miniWidgetContainer in store.miniWidgetContainersInCurrentView"
            :key="miniWidgetContainer.name"
            class="w-full overflow-y-auto mb-1"
          >
            <div v-if="miniWidgetContainer.name.startsWith('Bottom')">
              <span class="w-full px-1 2xl:text-sm text-xs text-left select-none text-slate-400">{{
                miniWidgetContainer.name
              }}</span>
              <div class="flex flex-col items-center w-full 2xl:px-3 overflow-x-hidden grow">
                <TransitionGroup name="fade">
                  <div
                    v-if="miniWidgetContainer.widgets.isEmpty()"
                    class="flex items-center justify-between w-full my-1"
                  >
                    ---
                  </div>
                  <div
                    v-for="widget in miniWidgetContainer.widgets"
                    :key="widget.hash"
                    class="flex items-center justify-center w-full border-[1px] border-[#FFFFFF15] rounded-md mx-2 my-[3px] 2xl:p-1 pl-1 pr-[2px] py-[2px] cursor-pointer"
                    :class="store.miniWidgetManagerVars(widget.hash).highlighted ? 'bg-[#CBCBCB64]' : 'bg-[#CBCBCB2A]'"
                    @mouseover="store.miniWidgetManagerVars(widget.hash).highlighted = true"
                    @mouseleave="store.miniWidgetManagerVars(widget.hash).highlighted = false"
                  >
                    <div class="flex items-center justify-start w-full overflow-auto">
                      <p
                        class="overflow-hidden select-none text-ellipsis whitespace-nowrap 2xl:text-sm text-xs ml-3 phone-portrait:!ml-1 phone-portrait:min-w-0 phone-portrait:whitespace-normal phone-portrait:[overflow-wrap:anywhere]"
                      >
                        {{ widget.name || widget.component }}
                      </p>
                    </div>
                    <v-divider vertical class="opacity-10 mr-1" />
                    <div
                      class="icon-btn mdi mdi-cog"
                      :class="{ 'opacity-20 cursor-not-allowed': !isCogIconEnabled(widget) }"
                      @click="openMiniWidgetConfig(widget)"
                    />
                    <div class="icon-btn mdi mdi-trash-can" @click="deleteMiniWidget(widget)" />
                  </div>
                </TransitionGroup>
              </div>
            </div>
          </div>
        </template>
      </ExpansiblePanel>
      <ExpansiblePanel
        v-for="miniWidgetContainer in miniWidgetsBars"
        :key="miniWidgetContainer.name"
        :compact="interfaceStore.isLg || interfaceStore.isOnSmallScreen ? true : false"
        invert-chevron
        hover-effect
        elevation-effect
        no-top-divider
        :is-expanded="miniWidgetContainer?.widgets!.length > 0"
      >
        <template #title>
          <div
            class="flex w-[90%] phone-portrait:w-4/5 phone-portrait:gap-1 justify-between items-center 2xl:text-[18px] xl:text-[16px] lg:text-[14px] phone-portrait:text-sm -mb-3 font-normal ml-2"
          >
            {{ miniWidgetContainer.name }}
            <v-badge
              :content="miniWidgetContainer.widgets?.length"
              color="#3B7B62"
              rounded="md"
              class="ml-10 phone-portrait:!ml-0 2xl:mb-1 opacity-90"
              :class="interfaceStore.isLg || interfaceStore.isOnSmallScreen ? 'scale-75' : ''"
            />
          </div>
        </template>
        <template #content>
          <div class="w-full mb-1">
            <div class="flex flex-col items-center w-full 2xl:px-3 overflow-x-hidden grow">
              <TransitionGroup name="fade">
                <div v-if="miniWidgetContainer?.widgets?.isEmpty()" class="flex items-center justify-between w-full">
                  ---
                </div>
                <div
                  v-for="widget in miniWidgetContainer.widgets"
                  :key="widget.hash"
                  class="flex items-center justify-center w-full border-[1px] border-[#FFFFFF15] rounded-md 2xl:mx-2 my-[3px] 2xl:p-1 pl-1 pr-[2px] py-[2px] cursor-pointer"
                  :class="store.miniWidgetManagerVars(widget.hash).highlighted ? 'bg-[#CBCBCB64]' : 'bg-[#CBCBCB2A]'"
                  @mouseover="store.miniWidgetManagerVars(widget.hash).highlighted = true"
                  @mouseleave="store.miniWidgetManagerVars(widget.hash).highlighted = false"
                >
                  <div class="flex items-center justify-start w-full overflow-auto">
                    <p
                      class="overflow-hidden select-none text-ellipsis whitespace-nowrap 2xl:text-sm text-xs ml-3 phone-portrait:!ml-1 phone-portrait:min-w-0 phone-portrait:whitespace-normal phone-portrait:[overflow-wrap:anywhere]"
                    >
                      {{ widget.name || widget.component }}
                    </p>
                  </div>
                  <v-divider vertical class="opacity-10 mr-1" />
                  <div
                    class="icon-btn mdi mdi-cog"
                    :class="{ 'opacity-20 cursor-not-allowed': !isCogIconEnabled(widget) }"
                    @click="openMiniWidgetConfig(widget)"
                  />
                  <div class="icon-btn mdi mdi-trash-can" @click="deleteMiniWidget(widget)" />
                </div>
              </TransitionGroup>
            </div>
          </div>
        </template>
      </ExpansiblePanel>
    </div>
  </div>
  <div ref="palette" class="flex items-center justify-between edit-panel bottom-panel" :class="{ active: editMode }">
    <div class="w-px h-full bg-[#FFFFFF18]" />
    <div
      class="flex flex-col items-center short-landscape:min-w-[9.5rem] 2xl:w-[40%] w-[35%] phone-portrait:min-w-[9rem] max-w-[280px] h-full text-white 2xl:pr-2 px-1 2xl:py-3 xl:py-4 lg:py-1 overflow-y-auto"
    >
      <div
        class="flex flex-col items-center justify-center w-full h-[50%] short-landscape:h-[42%] phone-portrait:h-auto phone-portrait:shrink-0"
      >
        <div class="w-full">
          <p class="2xl:text-md text-xs text-center pb-3 phone-portrait:!pb-1">{{ t`Widget type:` }}</p>
          <div
            class="flex w-full gap-3 mt-1 px-3 short-landscape:gap-1 short-landscape:px-1 phone-portrait:flex-col phone-portrait:!gap-1 phone-portrait:!px-1"
          >
            <v-btn
              v-for="mode in widgetModes"
              :key="mode"
              size="small"
              variant="flat"
              rounded="md"
              class="flex-1 min-w-0 text-xs short-landscape:!px-0 short-landscape:!text-[10px] short-landscape:!tracking-normal phone-portrait:!flex-none phone-portrait:w-full"
              :class="
                widgetMode === mode ? 'bg-[#3B7B62] text-white' : 'bg-[#27384255] text-[#FFFFFFAA] hover:brightness-125'
              "
              @click="selectWidgetMode(mode)"
            >
              {{ mode }}
            </v-btn>
          </div>
        </div>
      </div>
      <div
        class="flex flex-col items-center justify-start w-full h-[50%] phone-portrait:h-auto pl-2 phone-portrait:!pl-0"
      >
        <div
          v-show="widgetMode === 'Regular'"
          class="w-[90%] 2xl:text-[16px] text-xs text-center mt-6 short-landscape:mt-2 phone-portrait:!mt-2 phone-portrait:w-full"
        >
          {{ t`To be placed on the main view area` }}
        </div>
        <div
          v-show="widgetMode === 'Regular'"
          class="text-xs mt-3 short-landscape:mt-1 phone-portrait:!mt-1 2xl:px-3 px-2 rounded-lg"
        >
          {{ t`(Drag card to add)` }}
        </div>
        <div
          v-show="widgetMode === 'Mini'"
          class="w-[90%] 2xl:text-[16px] text-xs text-center mt-6 short-landscape:mt-2 phone-portrait:!mt-2 phone-portrait:w-full"
        >
          {{ t`To be placed on the top and bottom bars` }}
        </div>
        <div
          v-show="widgetMode === 'Mini'"
          class="text-xs mt-3 short-landscape:mt-1 phone-portrait:!mt-1 2xl:px-3 px-2 rounded-lg"
        >
          {{ t`(Drag card to add)` }}
        </div>
        <div v-show="widgetMode === 'Input'" class="mt-6 short-landscape:mt-2 phone-portrait:!mt-2">
          <v-btn
            type="flat"
            class="bg-[#FFFFFF33] text-white w-[95%] short-landscape:!px-0 short-landscape:!text-[10px] short-landscape:!tracking-normal phone-portrait:!px-1 phone-portrait:!text-[10px] phone-portrait:!tracking-normal"
            @click="addContainer"
            >{{ t`Add new container` }}
          </v-btn>
        </div>
      </div>
    </div>
    <div class="w-px h-full mr-3 bg-[#FFFFFF18]" />
    <div
      v-show="widgetMode === 'Regular'"
      ref="availableWidgetsContainer"
      class="flex items-center justify-between w-full h-full gap-3 overflow-x-scroll overflow-y-hidden text-white pr-2 cursor-pointer"
    >
      <div
        v-for="widget in allAvailableWidgets"
        :key="widget.name"
        class="flex flex-col items-center justify-between rounded-md bg-[#273842] hover:brightness-125 h-[90%] aspect-square cursor-pointer elevation-4 relative"
        :class="{ 'border-2 border-[#135da3]': widget.isExternal }"
        draggable="true"
        @dragstart="(event) => onRegularWidgetDragStart(event, widget)"
        @dragend="(event) => onRegularWidgetDragEnd(widget, event)"
        @touchstart="(event) => onRegularWidgetDragStart(event, widget)"
        @touchend="(event) => onRegularWidgetDragEnd(widget, event)"
      >
        <div
          v-if="widget.isExternal"
          class="absolute top-0 left-0 bg-[#135da3] text-white text-xs px-1 py-0.5 rounded-tl-md rounded-br-md"
        >
          {{ t`External` }}
        </div>

        <v-tooltip location="top" theme="light">
          <template #activator="{ props: tooltipProps }">
            <div />
            <img
              v-bind="tooltipProps"
              :src="widget.icon"
              alt="widget-icon"
              class="p-4 min-h-0 max-h-[75%] max-w-[95%] object-contain"
            />
            <div
              class="flex shrink-0 items-center justify-center w-full py-1 px-2 transition-all rounded-b-md text-white"
              :class="{ 'bg-[#135da3]': widget.isExternal, 'bg-[#3B7B62]': !widget.isExternal }"
            >
              <span class="whitespace-normal text-center">{{
                widget.name.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (str) => str.toUpperCase())
              }}</span>
            </div>
          </template>
          <div class="text-center">
            <div v-if="widget.isExternal">{{ widget.name }}</div>
            <div>{{ t`Drag to add` }}</div>
          </div>
        </v-tooltip>
      </div>
    </div>
    <div
      v-show="widgetMode === 'Mini'"
      ref="availableMiniWidgetsContainer"
      class="widget-palette flex items-center w-full h-full gap-3 overflow-x-scroll overflow-y-hidden pr-2"
    >
      <div
        v-for="miniWidget in availableMiniWidgetTypes"
        id="mini-widget-card"
        :ref="(el) => (miniWidgetContainers[miniWidget.component] = el as HTMLElement)"
        :key="miniWidget.hash"
        class="palette-card flex flex-col items-center w-auto justify-between rounded-md bg-[#273842] hover:brightness-125 h-[90%] cursor-pointer elevation-4 overflow-visible select-none"
        :draggable="false"
      >
        <div />
        <div id="draggable-mini-widget" class="palette-card-handle m-2 cursor-grab">
          <div class="palette-card-preview flex justify-center pointer-events-none min-w-[170px]">
            <MiniWidgetInstantiator :mini-widget="miniWidget" />
          </div>
        </div>
        <div
          class="palette-card-label flex items-center justify-center w-full py-1 px-2 transition-all bg-[#3B7B62] rounded-b-md text-white"
        >
          <span class="whitespace-normal text-center">{{
            miniWidget.name.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (str) => str.toUpperCase()) ||
            t`Very generic indicator`
          }}</span>
        </div>
      </div>
    </div>
    <div
      v-show="widgetMode === 'Input'"
      ref="availableCustomWidgetElementsContainer"
      class="widget-palette flex items-center w-full h-full gap-3 overflow-x-scroll overflow-y-hidden pr-2"
    >
      <div
        v-for="miniWidget in availableCustomWidgetElementsTypes"
        id="mini-widget-card"
        :key="miniWidget.hash"
        class="palette-card flex flex-col items-center w-auto justify-between rounded-md bg-[#273842] hover:brightness-125 h-[90%] cursor-pointer elevation-4 overflow-visible select-none"
        draggable="false"
      >
        <div />
        <div id="draggable-mini-widget" class="palette-card-handle m-2 cursor-grab">
          <div class="palette-card-preview flex justify-center pointer-events-none min-w-[170px]">
            <MiniWidgetInstantiator :mini-widget="miniWidget" />
          </div>
        </div>
        <div
          class="palette-card-label flex items-center justify-center w-full py-1 px-2 transition-all bg-[#3B7B62] rounded-b-md text-white"
        >
          <span class="whitespace-normal text-center">{{
            miniWidget.name.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (str) => str.toUpperCase()) ||
            t`Very generic indicator`
          }}</span>
        </div>
      </div>
    </div>
  </div>
  <teleport to="body">
    <GlassModal :is-visible="viewRenameDialogRevealed" class="rounded-lg">
      <v-card class="bg-transparent text-white w-[36rem] phone-portrait:max-w-[calc(100dvw-3.5rem)] pt-6 px-4 pb-2">
        <v-card-text>
          <p>{{ t`New view name` }}</p>
          <v-text-field v-model="newViewName" counter="25" variant="filled" />
          <v-switch
            v-model="store.currentView.showBottomBarOnBoot"
            :label="t`Show bottom bar on boot`"
            class="mt-2 mx-2"
            :color="store.currentView.showBottomBarOnBoot ? 'white' : undefined"
          />
        </v-card-text>
        <v-divider />
        <v-card-actions class="flex justify-between pt-3">
          <v-btn @click="viewRenameDialog.cancel">{{ t`Cancel` }}</v-btn>
          <v-btn @click="viewRenameDialog.confirm">{{ t`Save` }}</v-btn>
        </v-card-actions>
      </v-card>
    </GlassModal>
  </teleport>

  <SideConfigPanel v-if="store.elementToShowOnDrawer?.hash" position="right" hide-button appear>
    <ElementConfigPanel />
  </SideConfigPanel>
</template>

<script setup lang="ts">
import { useConfirmDialog, useElementSize, useTimeoutPoll } from '@vueuse/core'
import { t } from 'ttag'
import { v4 as uuid } from 'uuid'
import { computed, onMounted, ref, toRefs, watch } from 'vue'
import { nextTick } from 'vue'
import { type UseDraggableOptions, useDraggable, VueDraggable } from 'vue-draggable-plus'

import { defaultMiniWidgetManagerVars } from '@/assets/defaults'
import AttitudeImg from '@/assets/widgets/Attitude.png'
import CollapsibleContainerImg from '@/assets/widgets/CollapsibleContainer.png'
import CompassImg from '@/assets/widgets/Compass.png'
import CompassHUDImg from '@/assets/widgets/CompassHUD.png'
import DepthHUDImg from '@/assets/widgets/DepthHUD.png'
import DoItYourselfImg from '@/assets/widgets/DoItYourself.png'
import IFrameImg from '@/assets/widgets/IFrame.png'
import ImageViewImg from '@/assets/widgets/ImageView.png'
import MapImg from '@/assets/widgets/Map.png'
import MiniMapImg from '@/assets/widgets/MiniMap.png'
import MiniWidgetsBarImg from '@/assets/widgets/MiniWidgetsBar.png'
import MissionControlPanelImg from '@/assets/widgets/MissionControlPanel.png'
import PlotterImg from '@/assets/widgets/Plotter.png'
import RovSideViewImg from '@/assets/widgets/RovSideView.png'
import URLVideoPlayerImg from '@/assets/widgets/URLVideoPlayer.png'
import VideoPlayerImg from '@/assets/widgets/VideoPlayer.png'
import VirtualHorizonImg from '@/assets/widgets/VirtualHorizon.png'
import { useInteractionDialog } from '@/composables/interactionDialog'
import { openSnackbar } from '@/composables/snackbar'
import { getWidgetsFromBlueOS } from '@/libs/blueos'
import { isHorizontalScroll } from '@/libs/utils'
import { useAppInterfaceStore } from '@/stores/appInterface'
import { useMainVehicleStore } from '@/stores/mainVehicle'
import { useWidgetManagerStore } from '@/stores/widgetManager'
import type { Point2D, SizeRect2D } from '@/types/general'
import {
  type View,
  type Widget,
  CustomWidgetElementContainer,
  CustomWidgetElementType,
  ExternalWidgetSetupInfo,
  InternalWidgetSetupInfo,
  isMiniWidgetConfigurable,
  isWidgetConfigurable,
  MiniWidget,
  MiniWidgetContainer,
  MiniWidgetType,
  widgetDefaultSizes,
  WidgetType,
} from '@/types/widgets'

import ExpansiblePanel from './ExpansiblePanel.vue'
import GlassModal from './GlassModal.vue'
import ElementConfigPanel from './InputElementConfig.vue'
import MiniWidgetInstantiator from './MiniWidgetInstantiator.vue'
import SideConfigPanel from './SideConfigPanel.vue'

const { showDialog, closeDialog } = useInteractionDialog()

const interfaceStore = useAppInterfaceStore()
const store = useWidgetManagerStore()
const mainVehicleStore = useMainVehicleStore()

const openVehicleDefaultsImportModal = (): void => {
  logUserAction('Opened vehicle defaults import dialog')
  interfaceStore.openVehicleDefaultsViewsImport()
}

const miniWidgetsBars = computed(() => {
  let regularContainers = store.miniWidgetContainersInCurrentView.filter(
    (container) => !container.name.startsWith('Top') && !container.name.startsWith('Bottom')
  )
  let customContainers = getAllMiniWidgetFromCustomWidget()
  return [...regularContainers, ...customContainers]
})

const getAllMiniWidgetFromCustomWidget = (): MiniWidgetContainer[] => {
  const allCustomBases = store.currentView.widgets.filter(
    (widget) => widget.component === WidgetType.CollapsibleContainer
  )

  return allCustomBases.map((base) => {
    const baseName = base.name || t`Unnamed Custom Widget`
    const miniWidgets = base.options.elementContainers.flatMap(
      (container: CustomWidgetElementContainer) => container.elements
    )

    return {
      name: baseName,
      widgets: miniWidgets,
    }
  })
}

const trashList = ref<Widget[]>([])
watch(trashList, () => {
  nextTick(() => (trashList.value = []))
})

const forceUpdate = ref(0)

const ExternalWidgetSetupInfos = ref<ExternalWidgetSetupInfo[]>([])

watch(
  () => store.currentView.widgets,
  () => {
    forceUpdate.value++
  },
  { deep: true }
)

const props = defineProps<{
  /**
   * Whether or not the interface is in edit mode
   */
  editMode: boolean
}>()

const emit = defineEmits<{
  (e: 'update:editMode', editMode: boolean): void
  (e: 'paletteResize', height: number): void
}>()

const palette = ref<HTMLElement>()
const { height: paletteHeight } = useElementSize(palette)
watch(paletteHeight, (height) => emit('paletteResize', height))

watch(
  () => store.elementToShowOnDrawer,
  (newValue) => {
    if (newValue?.isCustomElement) interfaceStore.configPanelVisible = true
    if (!newValue) interfaceStore.configPanelVisible = false
  }
)

const isCogIconEnabled = (widget: MiniWidget): boolean => {
  return (
    Object.values(CustomWidgetElementType).includes(widget.component as unknown as CustomWidgetElementType) ||
    isMiniWidgetConfigurable[widget.component]
  )
}

const findUniqueName = (name: string): string => store.uniqueWidgetName(name, store.currentView)
/*
 * Makes a new widget with an unique name
 */
const makeNewWidget = (widget: WidgetType, name?: string, options?: Record<string, any>): InternalWidgetSetupInfo => {
  const newName = name || widget
  return {
    name: findUniqueName(newName),
    component: widget,
    options: options || {},
    icon: widgetImages[widget] as string,
    defaultSize: widgetDefaultSizes[widget],
  }
}

const makeWidgetUnique = (widget: InternalWidgetSetupInfo): InternalWidgetSetupInfo => {
  return {
    ...widget,
    name: findUniqueName(widget.name),
  }
}

const availableInternalWidgets = computed(() =>
  Object.values(WidgetType).map((widgetType) => {
    return {
      component: widgetType,
      name: widgetType,
      icon: widgetImages[widgetType] as string,
      options: {},
      defaultSize: widgetDefaultSizes[widgetType],
    }
  })
)

const allAvailableWidgets = computed(() => {
  return [
    ...ExternalWidgetSetupInfos.value.map((widget) => ({
      component: WidgetType.IFrame,
      icon: widget.iframeIcon,
      name: widget.name,
      isExternal: true,
      options: {
        source: widget.iframeUrl,
        isCollapsible: widget.collapsibleContainerName !== undefined,
        containerName: widget.collapsibleContainerName,
        startCollapsed: widget.startCollapsed ?? false,
        useVehicleAddressAsBase: widget.useExtensionPathAsBaseUrl ?? false,
        contentZoom: widget.contentZoom ?? 1,
        scaleContentWithWidget: widget.scaleContentWithWidget ?? true,
      },
      defaultSize: widgetDefaultSizes[WidgetType.IFrame],
    })),
    ...availableInternalWidgets.value.map((widget) => ({
      ...widget,
      isExternal: false,
    })),
  ]
})

const availableMiniWidgetTypes = computed(() =>
  Object.values(MiniWidgetType).map((widgetType) => ({
    component: widgetType,
    name: widgetType,
    options: {},
    hash: uuid(),
    managerVars: defaultMiniWidgetManagerVars,
  }))
)

const availableCustomWidgetElementsTypes = computed(() =>
  Object.values(CustomWidgetElementType).map((widgetType) => ({
    component: widgetType,
    name: widgetType,
    options: {},
    hash: uuid(),
    managerVars: defaultMiniWidgetManagerVars,
  }))
)
const widgetImages = {
  Attitude: AttitudeImg,
  CollapsibleContainer: CollapsibleContainerImg,
  Compass: CompassImg,
  CompassHUD: CompassHUDImg,
  DepthHUD: DepthHUDImg,
  DoItYourself: DoItYourselfImg,
  IFrame: IFrameImg,
  ImageView: ImageViewImg,
  Map: MapImg,
  MiniMap: MiniMapImg,
  MiniWidgetsBar: MiniWidgetsBarImg,
  MissionControlPanel: MissionControlPanelImg,
  Plotter: PlotterImg,
  RovSideView: RovSideViewImg,
  URLVideoPlayer: URLVideoPlayerImg,
  VideoPlayer: VideoPlayerImg,
  VirtualHorizon: VirtualHorizonImg,
}

const widgetAddMenuGroupOptions = {
  name: 'generalGroup',
  pull: 'clone',
  put: false,
  revertClone: false,
}

const editMode = toRefs(props).editMode

const viewBeingRenamed = ref(store.currentView)
const newViewName = ref('')
const viewRenameDialogRevealed = ref(false)
const viewRenameDialog = useConfirmDialog(viewRenameDialogRevealed)
viewRenameDialog.onConfirm(() => {
  logUserAction(`Renamed view '${viewBeingRenamed.value.name}' to '${newViewName.value}'`)
  store.renameView(viewBeingRenamed.value, newViewName.value)
  newViewName.value = ''
})
viewRenameDialog.onCancel(() => {
  logUserAction(`Cancelled rename of view '${viewBeingRenamed.value.name}'`)
  newViewName.value = ''
})

const addNewView = (): void => {
  if (!viewRenameDialogRevealed.value) {
    logUserAction('Added new view')
    store.addView()
    forceUpdate.value++
    renameView(store.currentView)
  }
}

const selectView = (view: View): void => {
  logUserAction(`Selected view '${view.name}'`)
  store.selectView(view)
}

const deleteView = (view: View): void => {
  logUserAction(`Deleted view '${view.name}'`)
  store.deleteView(view)
}

const duplicateView = (view: View): void => {
  logUserAction(`Duplicated view '${view.name}'`)
  store.duplicateView(view)
}

const exportView = (view: View): void => {
  logUserAction(`Exported view '${view.name}'`)
  store.exportView(view)
}

const importView = (e: Event): void => {
  logUserAction('Imported view from file')
  store.importView(e)
}

const exportViewsGroup = (): void => {
  logUserAction('Exported views group')
  store.exportViewsGroup(store.currentProfile)
}

const importViewsGroup = (e: Event): void => {
  logUserAction('Imported views group from file')
  store.importViewsGroup(e)
}

const toggleSnapToGrid = (): void => {
  logUserAction(`${store.snapToGrid ? 'Disabled' : 'Enabled'} snap-to-grid`)
  store.snapToGrid = !store.snapToGrid
}

const deleteWidget = (widget: Widget): void => {
  logUserAction(`Deleted widget '${widget.name}'`)
  store.deleteWidget(widget)
}

const deleteMiniWidget = (miniWidget: MiniWidget): void => {
  logUserAction(`Deleted mini-widget '${miniWidget.component}'`)
  store.deleteMiniWidget(miniWidget)
}

const addContainer = (): void => {
  logUserAction('Added new container widget')
  store.addWidget(makeNewWidget(WidgetType.CollapsibleContainer), store.currentView)
}

const exitEditMode = (): void => {
  logUserAction('Exited interface edit mode')
  emit('update:editMode', false)
}

const openMiniWidgetConfig = (widget: MiniWidget): void => {
  store.miniWidgetManagerVars(widget.hash).configMenuOpen = true
}

const selectWidgetMode = (mode: WidgetPaletteMode): void => {
  if (widgetMode.value === mode) return
  widgetMode.value = mode
  logUserAction(`Switched widget palette to '${mode}' mode`)
}

const renameView = (view: View): void => {
  logUserAction(`Opened rename dialog for view '${view.name}'`)
  viewBeingRenamed.value = view
  newViewName.value = view.name
  viewRenameDialogRevealed.value = true
}

const toggleViewVisibility = (view: View): void => {
  if (view.visible && view === store.currentView) {
    showDialog({
      message: t`You cannot hide the current view.`,
      variant: 'error',
      maxWidth: 400,
    })
    return
  }
  view.visible = !view.visible
  logUserAction(`Set view '${view.name}' visibility to ${view.visible}`)
}

const resetViewsGroup = (): void => {
  showDialog({
    message: t`Are you sure you want to reset your views to the defaults?`,
    actions: [
      {
        text: t`cancel`,
        action: () => {
          closeDialog()
        },
      },
      {
        text: t`reset`,
        action: () => {
          logUserAction('Reset views group to defaults')
          store.resetViewsGroup()
          closeDialog()
        },
      },
    ],
    variant: 'warning',
  })
}

const availableWidgetsContainer = ref()
const availableMiniWidgetsContainer = ref()
const availableCustomWidgetElementsContainer = ref()

// @ts-ignore: Documentation is not clear on what generic should be passed to 'UseDraggableOptions'
const miniWidgetsContainerOptions = ref<UseDraggableOptions>({
  animation: '150',
  group: widgetAddMenuGroupOptions,
  sort: false,
  forceFallback: true,
  fallbackOnBody: true,
})
useDraggable(availableMiniWidgetsContainer, availableMiniWidgetTypes, miniWidgetsContainerOptions)

const getExternalWidgetSetupInfos = async (notifyOnError = true): Promise<void> => {
  try {
    const vehicleAddress = await mainVehicleStore.getVehicleAddress()
    const widgets = await getWidgetsFromBlueOS(vehicleAddress)
    // Swapping in an identical list would re-render the widget row under a user dragging from it
    if (JSON.stringify(widgets) === JSON.stringify(ExternalWidgetSetupInfos.value)) return
    ExternalWidgetSetupInfos.value = widgets
  } catch (error) {
    console.error('Could not fetch external widgets from BlueOS:', error)
    // Only surface the error to the user when the vehicle is reachable; while it is offline we
    // expect the fetch to fail and a retry will run automatically once it comes online (issue #2650).
    if (notifyOnError && mainVehicleStore.isVehicleOnline) {
      const errorMessage = t`Error getting info around external widgets from BlueOS.`
      openSnackbar({ message: errorMessage, variant: 'error', closeButton: true })
    }
  }
}

watch(
  () => mainVehicleStore.isVehicleOnline,
  (isOnline) => {
    if (!isOnline) return
    getExternalWidgetSetupInfos()
  }
)

// Extensions can add widgets at any time, so refresh the list while it is on screen
const externalWidgetsPoll = useTimeoutPoll(async () => {
  // Offline ticks would only time out; the online watcher above refetches on reconnect
  if (mainVehicleStore.isVehicleOnline) await getExternalWidgetSetupInfos(false)
}, 10000)
watch(
  () => props.editMode,
  (isEditing) => (isEditing ? externalWidgetsPoll.resume() : externalWidgetsPoll.pause()),
  { immediate: true }
)

// @ts-ignore: Documentation is not clear on what generic should be passed to 'UseDraggableOptions'
const customWidgetElementContainerOptions = ref<UseDraggableOptions>({
  animation: '150',
  group: widgetAddMenuGroupOptions,
  sort: false,
  forceFallback: true,
  fallbackOnBody: true,
})
useDraggable(
  availableCustomWidgetElementsContainer,
  availableCustomWidgetElementsTypes,
  customWidgetElementContainerOptions
)

onMounted(() => {
  getExternalWidgetSetupInfos()
  const widgetContainers = [
    availableWidgetsContainer.value,
    availableMiniWidgetsContainer.value,
    availableCustomWidgetElementsContainer.value,
  ]
  widgetContainers.forEach((container) => {
    container.addEventListener(
      'wheel',
      function (e: WheelEvent) {
        // In case of horizontal scroll skip the previous wheel event and let the horizontal scroll work
        if (isHorizontalScroll(e)) return

        const scrollBy = Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX

        container.scrollLeft += Math.sign(scrollBy) * Math.min(Math.abs(scrollBy), 100)

        // Prevents this wheel to avoid a following scroll to happens and act simultaneously
        e.preventDefault()
      },
      { passive: false }
    )
  })
})

const widgetModes = ['Regular', 'Mini', 'Input'] as const
type WidgetPaletteMode = (typeof widgetModes)[number]
const widgetMode = ref<WidgetPaletteMode>('Regular')

// Resize mini widgets so they fit the layout when the widget mode is set to mini widgets
const miniWidgetContainers = ref<Record<string, HTMLElement>>({})
watch(widgetMode, async (newValue: string): Promise<void> => {
  if (newValue !== 'Mini') return
  await nextTick()
  Object.values(miniWidgetContainers.value).forEach((element: HTMLElement) => {
    if (element.scrollWidth > element.clientWidth) {
      const ratio = element.clientWidth / element.scrollWidth
      const actualElement = element.children[1] as HTMLElement
      actualElement.style.transform = `scale(${ratio})`
    }
  })
})

// Cached references for performance
let cachedMainViewElement: HTMLElement | null = null
let cachedMainViewRect: DOMRect | null = null
let cachedWidgetSize: SizeRect2D | null = null
let rafId: number | null = null
let pendingPosition: Point2D | null = null

// Get the coordinates of the widget being dragged and update the drag state
const onRegularWidgetDragStart = (event: Event, widget: InternalWidgetSetupInfo): void => {
  const target = event.target as HTMLElement
  if (target) {
    target.style.opacity = '0.5'
  }

  // Cache references for performance
  cachedMainViewElement = document.querySelector('.main-view') as HTMLElement
  if (cachedMainViewElement) {
    cachedMainViewRect = cachedMainViewElement.getBoundingClientRect()
  }
  cachedWidgetSize = widget.defaultSize ?? { width: 0.2, height: 0.36 }

  store.widgetDragState = {
    widget,
    position: null,
  }

  document.addEventListener('dragover', onDragOver, { passive: false })
  document.addEventListener('touchmove', onTouchMove, { passive: true })
}

// Track drag position for ghost preview
const onDragOver = (event: DragEvent): void => {
  event.preventDefault()
  // Store position but don't update state yet - will be updated in RAF
  if (cachedMainViewElement && cachedMainViewRect) {
    pendingPosition = calculatePosition(event.clientX, event.clientY)
    scheduleUpdate()
  }
}

// Track touch move for ghost preview
const onTouchMove = (event: TouchEvent): void => {
  if (store.widgetDragState.widget && event.touches.length > 0 && cachedMainViewElement && cachedMainViewRect) {
    const touch = event.touches[0]
    pendingPosition = calculatePosition(touch.clientX, touch.clientY)
    scheduleUpdate()
  }
}

// Schedule position update using requestAnimationFrame for smooth 60fps updates
const scheduleUpdate = (): void => {
  if (rafId !== null) {
    return // Already scheduled
  }
  rafId = requestAnimationFrame(() => {
    if (pendingPosition !== null) {
      store.widgetDragState.position = pendingPosition
      pendingPosition = null
    }
    rafId = null
  })
}

// Update the drag position for ghost preview
const calculatePosition = (clientX: number, clientY: number): Point2D | null => {
  if (!cachedMainViewElement || !cachedMainViewRect || !cachedWidgetSize || !store.widgetDragState.widget) {
    return null
  }

  // Will now only recalculate if significantly different to avoid constant recalculation
  const currentRect = cachedMainViewElement.getBoundingClientRect()
  if (
    Math.abs(currentRect.left - (cachedMainViewRect?.left ?? 0)) > 1 ||
    Math.abs(currentRect.top - (cachedMainViewRect?.top ?? 0)) > 1 ||
    Math.abs(currentRect.width - (cachedMainViewRect?.width ?? 0)) > 1 ||
    Math.abs(currentRect.height - (cachedMainViewRect?.height ?? 0)) > 1
  ) {
    cachedMainViewRect = currentRect
  }

  const isWithinMainView =
    clientX >= cachedMainViewRect.left &&
    clientX <= cachedMainViewRect.right &&
    clientY >= cachedMainViewRect.top &&
    clientY <= cachedMainViewRect.bottom

  if (isWithinMainView) {
    // Calculate position relative to main-view
    const dropX = (clientX - cachedMainViewRect.left) / cachedMainViewRect.width
    const dropY = (clientY - cachedMainViewRect.top) / cachedMainViewRect.height
    // Center the widget on the drop position
    const x = Math.max(0, Math.min(1 - cachedWidgetSize.width, dropX - cachedWidgetSize.width / 2))
    const y = Math.max(0, Math.min(1 - cachedWidgetSize.height, dropY - cachedWidgetSize.height / 2))
    return { x, y }
  }

  return null
}

// Places the widget if it is within the main-view
const onRegularWidgetDragEnd = (widget: InternalWidgetSetupInfo, event: DragEvent | TouchEvent): void => {
  // Cancel any pending RAF updates
  if (rafId !== null) {
    cancelAnimationFrame(rafId)
    rafId = null
  }

  if (pendingPosition !== null) {
    store.widgetDragState.position = pendingPosition
    pendingPosition = null
  }

  // Remove global event listeners added in onRegularWidgetDragStart
  document.removeEventListener('dragover', onDragOver)
  document.removeEventListener('touchmove', onTouchMove)

  let clientX: number
  let clientY: number

  // Gets the coordinates the user released the widget at
  if ('changedTouches' in event) {
    const touch = event.changedTouches[0]
    clientX = touch.clientX
    clientY = touch.clientY
  } else {
    clientX = event.clientX
    clientY = event.clientY
  }

  // If the main-view element is not found, return the opacity of the dragged widget card to 1 (previously set to 0.5 on onRegularWidgetDragStart)
  const mainViewElement = cachedMainViewElement || (document.querySelector('.main-view') as HTMLElement)
  if (!mainViewElement) {
    const widgetCards = document.querySelectorAll('[draggable="true"]')
    widgetCards.forEach((card) => {
      ;(card as HTMLElement).style.opacity = '1'
    })
    // Clear drag and other cached references
    store.widgetDragState = { widget: null, position: null }
    cachedMainViewElement = null
    cachedMainViewRect = null
    cachedWidgetSize = null
    return
  }

  // Use cached rect if available, otherwise get it fresh
  const mainViewRect = cachedMainViewRect || mainViewElement.getBoundingClientRect()

  // Checks if the final dragged widget coordinates are within the main-view's bounding rectangle
  const isWithinMainView =
    clientX >= mainViewRect.left &&
    clientX <= mainViewRect.right &&
    clientY >= mainViewRect.top &&
    clientY <= mainViewRect.bottom

  if (isWithinMainView) {
    // Use the last tracked position if available, otherwise calculate from event
    let dropPosition: Point2D
    if (store.widgetDragState.position) {
      dropPosition = store.widgetDragState.position
    } else {
      const dropX = (clientX - mainViewRect.left) / mainViewRect.width
      const dropY = (clientY - mainViewRect.top) / mainViewRect.height
      const widgetSize = cachedWidgetSize || widget.defaultSize || { width: 0.2, height: 0.36 }
      dropPosition = {
        x: Math.max(0, Math.min(1 - widgetSize.width, dropX - widgetSize.width / 2)),
        y: Math.max(0, Math.min(1 - widgetSize.height, dropY - widgetSize.height / 2)),
      }
    }
    logUserAction(`Added widget '${widget.name}' (${widget.component}) to view '${store.currentView.name}'`)
    store.addWidget(makeWidgetUnique(widget), store.currentView, dropPosition)
  }

  const widgetCards = document.querySelectorAll('[draggable="true"]')
  widgetCards.forEach((card) => {
    ;(card as HTMLElement).style.opacity = '1'
  })

  // Again, clear drag state and cached references
  store.widgetDragState = { widget: null, position: null }
  cachedMainViewElement = null
  cachedMainViewRect = null
  cachedWidgetSize = null
}
</script>

<style scoped>
.edit-panel {
  transition: all 0.2s;
  position: absolute;
  z-index: 60;
  background-color: #041e2e;
}
.left-panel {
  top: 0%;
  width: 22%;
  left: -22%;
}
.left-panel.active {
  left: 0%;
}
.middle-panel {
  bottom: -20%;
  left: -20%;
  height: 20%;
  width: 22%;
}
.middle-panel.active {
  bottom: 0%;
  left: 0%;
}
.bottom-panel {
  --edit-palette-height: 22%;
  right: 0%;
  bottom: calc(-1 * var(--edit-palette-height));
  height: var(--edit-palette-height);
  width: 78%;
}
@screen short-landscape {
  .bottom-panel {
    --edit-palette-height: max(22%, 9rem);
  }
}
.bottom-panel.active {
  bottom: 0%;
}
@screen phone-portrait {
  .left-panel {
    width: var(--edit-sidebar-width);
    left: calc(-1 * var(--edit-sidebar-width));
  }

  .left-panel.active {
    left: 0;
  }

  .bottom-panel {
    --edit-palette-height: var(--portrait-palette-height);
    width: 100%;
  }
}

.v-expansion-panel {
  background-color: rgba(0, 0, 0, 0);
  color: white;
}

.icon-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 1.5rem;
  aspect-ratio: 1;
  font-size: 0.875rem;
  line-height: 1.25rem;
  margin-left: 0.25rem;
  transition: all;
  border-radius: 0.125rem;
  cursor: pointer;
  opacity: 0.8;
}

.wrapclass {
  overflow: hidden;
  text-overflow: ellipsis;
}

/* A card being dragged shows only its widget, so its footprint in the bars matches what will be dropped */
.palette-card.sortable-fallback,
:not(.widget-palette) > .palette-card.sortable-ghost {
  visibility: hidden;
}
.palette-card.sortable-fallback .palette-card-preview,
:not(.widget-palette) > .palette-card.sortable-ghost .palette-card-preview {
  visibility: visible;
}
:not(.widget-palette) > .palette-card.sortable-ghost {
  height: auto;
}
:not(.widget-palette) > .palette-card.sortable-ghost .palette-card-handle {
  margin: 0;
}
:not(.widget-palette) > .palette-card.sortable-ghost .palette-card-preview {
  min-width: 0;
}
:not(.widget-palette) > .palette-card.sortable-ghost .palette-card-label {
  display: none;
}
</style>
