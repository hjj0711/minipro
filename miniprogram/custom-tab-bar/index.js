// 自定义底部 tab：原生 tabBar 字号固定（约 10px）改不了，所以自己画（app.json 里 tabBar.custom = true）
// 各 tab 页 onShow 里 this.getTabBar().setData({ selected }) 标出当前页
const { GAMES, IDS } = require('../games.js')

Component({
  data: {
    selected: 0,
    list: IDS.map(id => ({ path: `/pages/${id}/${id}`, text: GAMES[id].name, icon: id }))
      .concat({ path: '/pages/mine/mine', text: '我的', icon: 'mine' }),
  },
  methods: {
    onTap(e) {
      const i = e.currentTarget.dataset.i
      if (i !== this.data.selected) wx.switchTab({ url: this.data.list[i].path })
    },
  },
})
