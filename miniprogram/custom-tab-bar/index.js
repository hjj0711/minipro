// 自定义底部 tab：原生 tabBar 字号固定（约 10px）改不了，所以自己画（app.json 里 tabBar.custom = true）
// 各 tab 页 onShow 里 this.getTabBar().setData({ selected }) 标出当前页
// 选中项：图标放进该彩种主题色的胶囊里（白色图标），文字用主题色加粗；没选中的是浅灰
const { GAMES, IDS } = require('../games.js')

Component({
  data: {
    selected: 0, dialogOpen: false,
    list: IDS.map(id => ({ path: `/pages/${id}/${id}`, text: GAMES[id].name, icon: id, color: GAMES[id].theme.accent }))
      .concat({ path: '/pages/mine/mine', text: '我的', icon: 'mine', color: '#33384B' }),
  },
  methods: {
    onTap(e) {
      const i = e.currentTarget.dataset.i
      if (!this.data.dialogOpen && i !== this.data.selected) wx.switchTab({ url: this.data.list[i].path })
    },
  },
})
