import {
    Body,
    Controller,
    Delete,
    Get,
    Path,
    Post,
    Put,
    Query,
    Response,
    Route,
    Security,
    SuccessResponse,
    Tags,
} from 'tsoa'
import { callTool } from '../../tools/local'
import { httpError, isNotFound, isValidationError } from './_http-errors'

export interface Movie {
    id: number
    title: string
    status: string
    description?: string
    iasn?: string
    imdbId?: string
    releasedAt?: string
    createdAt: string
    updatedAt: string

    // Embedded rating fields
    rating?: number | null
    review?: string | null
    ratedAt?: string | null
}

export interface ListMoviesResponse {
    movies: Movie[]
    total: number
}

export interface CreateMovieRequest {
    title: string
    description?: string
    iasn?: string
    imdbId?: string
    releasedAt?: string
    status?: string
    /**
     * Your rating, a whole number from 1 to 10.
     * @minimum 1
     * @maximum 10
     */
    rating?: number
    /** Your review text. */
    review?: string
}

export interface UpdateMovieRequest {
    id: number
    title?: string
    description?: string
    iasn?: string
    imdbId?: string
    releasedAt?: string
    status?: string
    /**
     * Your rating, a whole number from 1 to 10. `null` clears it.
     * @minimum 1
     * @maximum 10
     */
    rating?: number | null
    /** Your review text. `null` clears it. */
    review?: string | null
}

@Route('api/movies')
@Tags('Movies')
export class MoviesController extends Controller {
    @Get()
    @Security('api_key')
    @SuccessResponse('200', 'Movies retrieved successfully')
    public async listMovies(
        @Query() status?: string,
        @Query() minRating?: number,
        @Query() search?: string,
        @Query() limit?: number,
        @Query() offset?: number,
    ): Promise<ListMoviesResponse> {
        const result = await callTool('list-movies', {
            status,
            minRating,
            search,
            limit,
            offset,
        })
        return result as ListMoviesResponse
    }

    @Get('{id}')
    @Security('api_key')
    @SuccessResponse('200', 'Movie retrieved successfully')
    @Response('404', 'Movie not found')
    public async getMovie(@Path() id: number): Promise<Movie> {
        try {
            const result = await callTool('get-movie', { id })
            return result as Movie
        } catch (err: any) {
            if (isNotFound(err)) {
                throw httpError(404, 'Movie not found')
            }
            throw err
        }
    }

    @Post()
    @Security('jwt', ['admin'])
    @SuccessResponse('201', 'Movie created successfully')
    public async createMovie(@Body() body: CreateMovieRequest): Promise<Movie> {
        try {
            const result = await callTool('create-movie', body)
            this.setStatus(201)
            return result as Movie
        } catch (err: any) {
            if (isValidationError(err)) throw httpError(400, err.message)
            throw err
        }
    }

    @Put('{id}')
    @Security('jwt', ['admin'])
    @SuccessResponse('200', 'Movie updated successfully')
    @Response('404', 'Movie not found')
    public async updateMovie(
        @Path() id: number,
        @Body() body: UpdateMovieRequest,
    ): Promise<Movie> {
        try {
            const result = await callTool('update-movie', {
                ...(body as any),
                id,
            })
            return result as Movie
        } catch (err: any) {
            if (isNotFound(err)) {
                throw httpError(404, 'Movie not found')
            }
            if (isValidationError(err)) throw httpError(400, err.message)
            throw err
        }
    }

    @Delete('{id}')
    @Security('jwt', ['admin'])
    @SuccessResponse('200', 'Movie deleted successfully')
    @Response('404', 'Movie not found')
    public async deleteMovie(
        @Path() id: number,
    ): Promise<{ success: boolean }> {
        try {
            await callTool('delete-movie', { id })
            return { success: true }
        } catch (err: any) {
            if (isNotFound(err)) {
                throw httpError(404, 'Movie not found')
            }
            throw err
        }
    }
}
