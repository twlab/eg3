---
sidebar_position: 1
---

# Datahub syntax

A datahub is a [JSON](http://json.org/) file describing a set of tracks
in the browser. A datahub file is an array of tracks, which are also
defined in JSON syntax:

``` json
[
    {
    "type": "track_type1",
    "name": "track_name1",
    "url": "track_url1",
    "showOnHubLoad": true,
    "options": {
        "color": "red"
        }
    },
    {
    "type": "track_type2",
    "name": "track_name2",
    "url": "track_url2",
    "showOnHubLoad": true,
    "options": {
        "color": "blue"
        }
    }
]
```

Each track is described by the properties listed in [Track properties](./track_properties.md). A complete
hub and an example of every track type are in [Example data hub](./example_datahub.md).

Set `"showOnHubLoad": true` on each track you want to display immediately. To try a searchable gene track, download the [GENCODE v50 hub for hg38](./example_datahub.md#example-refbed-track). It includes the [name index URL](./track_properties.md#search-index) and uses the hosted annotation files.

## Load a datahub

For remote tracks, [host the files](../tracks/file-tracks.md) where the Browser can read them. You can upload the hub JSON from your computer or host the JSON as well.

- In **Tracks** > **Remote Tracks** > **Add Data Hubs**, enter a **Remote Hub URL** and click **Load Hub**. Alternatively, drop a JSON file on **Upload Hub File**. For an uploaded hub, use full URLs for the data and indexes. Both options also accept [JSON5](https://json5.org/).
- To share a link, use the [`hub` URL parameter](../url-params.md) with a JSON or JSON5 hub, for example `https://epigenomegateway.wustl.edu/browser/?genome=mm10&hub=https://your.host/your.hub.json`. In these links, data files, coordinate indexes and gene search indexes can use paths relative to the hub file.
- For React applications, see [loading a hub in an embed](../installation.md#search-resizing-and-remote-tracks-in-an-embed).
- If the track files themselves are on your computer, use **Tracks** > **Local Tracks** > **Add Local Hub**. See [Local tracks](../tracks/local-tracks.md).

The tracks of the hub that are not displayed are listed in **Tracks** > **Track Facet Table**,
where they can be found by their [metadata](./track_properties.md#metadata) and added to the view.
