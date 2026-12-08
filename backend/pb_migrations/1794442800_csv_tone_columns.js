// Keep legacy and unformatted jobs in their existing identity space. Formatted
// jobs are distinct by their canonical list of declared tone columns.
migrate((app) => {
  const jobs = app.findCollectionByNameOrId('import_jobs')
  jobs.fields.add(new TextField({ name: 'csv_tone_columns', max: 524288 }))
  jobs.indexes = jobs.indexes.map(index => index.includes('idx_import_jobs_mapping_dedup')
    ? index + " AND csv_tone_columns = ''" : index)
  jobs.indexes.push("CREATE UNIQUE INDEX idx_import_jobs_tone_dedup ON import_jobs (project, file_hash, mode, COALESCE(project_file, ''), csv_pdf_page_column, csv_tone_columns) WHERE status != 'failed' AND csv_tone_columns != ''")
  app.save(jobs)
}, (app) => {
  if (app.findRecordsByFilter('import_jobs', "csv_tone_columns != ''", "", 1, 0).length) {
    throw new Error('Retain CSV tone formatting settings before rolling back this migration.')
  }
  const jobs = app.findCollectionByNameOrId('import_jobs')
  jobs.indexes = jobs.indexes.filter(index => !index.includes('idx_import_jobs_tone_dedup')).map(index =>
    index.includes('idx_import_jobs_mapping_dedup') ? index.replace(" AND csv_tone_columns = ''", '') : index)
  jobs.fields.removeByName('csv_tone_columns')
  app.save(jobs)
})
