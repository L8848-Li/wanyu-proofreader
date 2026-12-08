migrate(app => {
  const users = app.findCollectionByNameOrId("users")
  const preferences = new Collection({
    name: "contribution_preferences", type: "base",
    listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null
  })
  preferences.fields.add(
    new RelationField({ name: "user", collectionId: users.id, required: true, maxSelect: 1, cascadeDelete: true }),
    new SelectField({ name: "visibility", values: ["anonymous", "public"], maxSelect: 1, required: true })
  )
  preferences.indexes = ["CREATE UNIQUE INDEX idx_contribution_preferences_user ON contribution_preferences (user)"]
  app.save(preferences)

  const events = app.findCollectionByNameOrId("verification_events")
  events.indexes.push("CREATE INDEX idx_verification_events_adoption_page ON verification_events (page, project, created DESC) WHERE kind = 'final_adoption' AND assist_publication = ''")
  app.save(events)
}, app => {
  const events = app.findCollectionByNameOrId("verification_events")
  events.indexes = events.indexes.filter(sql => !sql.includes("idx_verification_events_adoption_page"))
  app.save(events)
  app.delete(app.findCollectionByNameOrId("contribution_preferences"))
})
