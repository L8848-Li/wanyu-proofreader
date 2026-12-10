// Keep matching evidence separate from the imported CSV and from reviewed corrections.
migrate(app => {
  const pages = app.findCollectionByNameOrId('pages')
  pages.fields.add(
    new TextField({ name: 'scan_source_regions_json', max: 32768, hidden: true }),
    new TextField({ name: 'reviewed_source_region_json', max: 4096, hidden: true })
  )
  app.save(pages)

  const relation = (name, table, required) => new RelationField({
    name, collectionId: app.findCollectionByNameOrId(table).id,
    maxSelect: 1, required, cascadeDelete: required
  })
  const feedback = new Collection({ name: 'source_region_feedback', type: 'base',
    listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null })
  feedback.fields.add(
    relation('project', 'projects', true), relation('page', 'pages', true),
    relation('reporter', 'users', false), relation('reviewer', 'users', false),
    new SelectField({ name: 'status', values: ['pending', 'accepted', 'dismissed'], maxSelect: 1, required: true }),
    new TextField({ name: 'snapshot_json', max: 16384, required: true }),
    new TextField({ name: 'submission_key', max: 64, required: true }),
    new AutodateField({ name: 'created', onCreate: true }),
    new AutodateField({ name: 'updated', onCreate: true, onUpdate: true })
  )
  feedback.indexes = [
    'CREATE INDEX idx_source_feedback_queue ON source_region_feedback (project, status, created DESC, id DESC)',
    "CREATE UNIQUE INDEX idx_source_feedback_pending ON source_region_feedback (submission_key) WHERE status = 'pending'"
  ]
  app.save(feedback)
}, app => {
  if (app.countRecords('source_region_feedback') > 0 ||
      app.findRecordsByFilter('pages', 'reviewed_source_region_json != "" || scan_source_regions_json != ""', '', 1, 0).length) {
    throw new Error('回退前请先保存并迁移已有定位和反馈。')
  }
  app.delete(app.findCollectionByNameOrId('source_region_feedback'))
  const pages = app.findCollectionByNameOrId('pages')
  pages.fields.removeByName('scan_source_regions_json')
  pages.fields.removeByName('reviewed_source_region_json')
  app.save(pages)
})
