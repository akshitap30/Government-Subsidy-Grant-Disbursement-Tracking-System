import { useQuery } from '@tanstack/react-query'
import axios from 'axios'
import { apiClient, getErrorMessage } from '@/api/client'
import type { ApiResponse } from '@/types/api'
import indiaDistricts from '@/lib/indiaDistricts.json'

interface District { state: string; district: string }

// Snapshot from src/main/resources/india-districts.tsv for use while the live directory starts.
const bundledDirectory = Object.entries(indiaDistricts).flatMap(([state, districts]) =>
  districts.map(district => ({ state, district })),
)

function useJurisdictionDirectory() {
  return useQuery({
    queryKey: ['jurisdiction-directory'],
    queryFn: async ({ signal }) => {
      let response
      try {
        response = await axios.get<ApiResponse<District[]>>('/api/v1/jurisdictions', {
          baseURL: apiClient.defaults.baseURL,
          timeout: 25_000,
          signal,
        })
      } catch (error) {
        if (axios.isAxiosError(error) && (!error.response || error.response.status >= 500 || error.response.status === 429)) {
          throw new Error('The location service is temporarily unavailable. Try loading locations again.')
        }
        throw new Error('The location directory could not be loaded.')
      }
      if (!Array.isArray(response.data?.data)) throw new Error('The location service returned an invalid response.')
      return response.data.data
    },
    // Retry read-only requests while Render wakes up, including after a proxy timeout.
    retry: (count, error) => count < 8 && error.message.startsWith('The location service is temporarily unavailable.'),
    retryDelay: 3_000,
    staleTime: 5 * 60_000,
  })
}

export function JurisdictionFields({ state, district, onChange, allowSaved = false }: District & {
  onChange: (state: string, district: string) => void
  allowSaved?: boolean
}) {
  const directory = useJurisdictionDirectory()
  const rows = directory.data ?? bundledDirectory
  const states = [...new Set([...(allowSaved && state ? [state] : []), ...rows.map(row => row.state)])].sort()
  const districts = [...new Set([...(allowSaved && district ? [district] : []),
    ...rows.filter(row => row.state === state).map(row => row.district)])].sort()
  const field = 'mt-1 block w-full rounded-md border border-slate-300 bg-white p-2 text-sm'

  return <div className="grid gap-3 sm:grid-cols-2">
    <label className="text-sm font-medium">State or union territory
      <select className={field} name="state" required disabled={states.length === 0} value={state} onChange={event => onChange(event.target.value, '')}>
        <option value="">{states.length ? 'Select state' : 'No states available'}</option>{states.map(value => <option key={value}>{value}</option>)}
      </select>
    </label>
    <label className="text-sm font-medium">District
      <select className={field} name="district" required disabled={!state || districts.length === 0} value={district} onChange={event => onChange(state, event.target.value)}>
        <option value="">{state ? "Select district" : "Select a state first"}</option>{districts.map(value => <option key={value}>{value}</option>)}
      </select>
    </label>
    {directory.isPending && <p role="status" className="text-sm sm:col-span-2">Connecting to the live location directory…</p>}
    {(directory.isError || directory.data?.length === 0) && <div className="text-sm sm:col-span-2">
      <p role="alert" className="text-rose-700">{directory.error ? getErrorMessage(directory.error) : 'No locations are available in the directory.'}</p>
      <button type="button" className="text-blue-700 underline" disabled={directory.isFetching}
        onClick={() => void directory.refetch()}>{directory.isFetching ? 'Loading locations…' : 'Retry loading locations'}</button>
    </div>}
  </div>
}
